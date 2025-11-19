import { rmSync, readdir } from 'fs';
import { join } from 'path';
import pino from 'pino';
import makeWASocket, { 
    useMultiFileAuthState, 
    Browsers, 
    DisconnectReason, 
    delay, 
    fetchLatestBaileysVersion, 
    makeCacheableSignalKeyStore 
} from '@whiskeysockets/baileys';
import { toDataURL } from 'qrcode';
import __dirname from './dirname.js';
import response from './response.js';
import axios from 'axios';

const sessions = new Map();
const retries = new Map();

// Directorio de sesiones
const sessionsDir = (sessionId = '') => {
  return join(__dirname, "sessions", sessionId ? sessionId : '');
};

// Verificar si existe sesión en memoria
const isSessionExists = (sessionId) => {
  return sessions.has(sessionId);
};

// Lógica de reconexión inteligente
const shouldReconnect = (sessionId) => {
  let maxRetries = parseInt(process.env.MAX_RETRIES ?? 0);
  let attempts = retries.get(sessionId) ?? 0;
  
  maxRetries = maxRetries < 1 ? 1 : maxRetries;
  
  if (attempts < maxRetries) {
    ++attempts;
    console.log('Reconnecting...', {
      'attempts': attempts,
      'sessionId': sessionId
    });
    retries.set(sessionId, attempts);
    return true;
  }
  return false;
};

const createSession = async (sessionId, isLegacy = false, res = null) => {
  // NOTA: Baileys ya no soporta modo Legacy real, forzamos MD internamente pero mantenemos params
  // Mantenemos la estructura de nombre de carpeta para que tu init() no se rompa
  const sessionFileName = (isLegacy ? "legacy_" : "md_") + sessionId + (isLegacy ? ".json" : "");
  
  const logger = pino({ level: 'warn' });

  // 1. Obtener estado de autenticación (Carpeta)
  const { state, saveCreds } = await useMultiFileAuthState(sessionsDir(sessionFileName));

  // 2. Obtener última versión de WhatsApp para evitar error 405
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`Creando sesión ${sessionId} usando v${version.join('.')}`);

  // 3. Configuración del Socket
  const sock = makeWASocket({
    version,
    auth: {
        creds: state.creds,
        // Esto optimiza la carga de llaves para que no sea lento
        keys: makeCacheableSignalKeyStore(state.keys, logger),
    },
    printQRInTerminal: false,
    logger: logger,
    browser: Browsers.ubuntu('Chrome'),
    generateHighQualityLinkPreview: true,
    // Parche para compatibilidad de mensajes antiguos (botones/listas)
    patchMessageBeforeSending: (message) => {
      const requiresPatch = !!(message.buttonsMessage || message.listMessage);
      if (requiresPatch) {
        message = {
          viewOnceMessage: {
            message: {
              messageContextInfo: {
                deviceListMetadataVersion: 2,
                deviceListMetadata: {},
              },
              ...message,
            },
          },
        };
      }
      return message;
    },
  });

  // Guardamos la sesión en memoria
  sessions.set(sessionId, {
    ...sock,
    isLegacy
  });

  // Evento: Actualizar credenciales
  sock.ev.on("creds.update", saveCreds);

  // Evento: Mensajes nuevos (Webhook)
  sock.ev.on("messages.upsert", async (chatUpdate) => {
    try {
      const msg = chatUpdate.messages[0];
      if (!msg.key.fromMe && chatUpdate.type === "notify") {
        // Filtramos mensajes de estado (status@broadcast)
        if (msg.key.remoteJid === "status@broadcast") return;

        const webhookData = {
            remote_id: msg.key.remoteJid,
            sessionId: sessionId,
            message_id: msg.key.id,
            message: msg.message
        };

        // Enviamos al webhook configurado
        sentWebHook(sessionId, webhookData);
      }
    } catch (err) {
        console.error("Error en messages.upsert:", err);
    }
  });

  // Evento: Actualización de conexión
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    
    const statusCode = lastDisconnect?.error?.output?.statusCode;

    if (connection === "open") {
      retries.delete(sessionId);
      console.log(`Sesión ${sessionId} conectada exitosamente.`);
    }

    if (connection === "close") {
      // Si fue logout (cerrar sesión desde el cel) o fallaron los reintentos
      if (statusCode === DisconnectReason.loggedOut || !shouldReconnect(sessionId)) {
        if (res && !res.headersSent) {
          response(res, 500, false, "Unable to create session.");
        }
        // Limpiamos sesión si fue logout
        if (statusCode === DisconnectReason.loggedOut) {
            deleteSession(sessionId, isLegacy);
        }
        return;
      }

      // Reconexión automática
      setTimeout(() => {
        createSession(sessionId, isLegacy, res);
      }, statusCode === DisconnectReason.restartRequired ? 0 : parseInt(process.env.RECONNECT_INTERVAL ?? 3000));
    }

    // Manejo del QR
    if (qr) {
      
      if (res && !res.headersSent) {
        try {
          const qrImage = await toDataURL(qr);
          response(res, 200, true, "QR code received, please scan the QR code...", {
            qr: qrImage
          });
          return; // Respuesta enviada, salimos
        } catch {
          console.log("no hay qr, error generando imagen");

          response(res, 500, false, "Unable to create QR code.");
        }
      }
      
      // Si ya se envió la respuesta HTTP y llega otro QR (raro), o falla el QR
      try {
        // Opcional: loguear logout si falla mucho
      } catch {}
    }
  });
};

const getSession = (sessionId) => {
  return sessions.get(sessionId) ?? null;
};

// Webhook para cambiar estado en backend
const setDeviceStatus = (sessionId, status) => {
  const url = `${process.env.APP_URL}/api/set-device-status/${sessionId}/${status}`;
  try {
    axios.post(url).catch(err => console.log("Error setting device status:", err.message));
  } catch {}
};

// Enviar mensaje recibido al backend
const sentWebHook = (sessionId, data) => {
  const url = `${process.env.APP_URL}/api/send-webhook/${sessionId}`;
  try {
    axios.post(url, {
      from: data.remote_id,
      message_id: data.message_id,
      message: data.message
    }).then(res => {
      // Si el backend responde OK y manda datos de respuesta automática
      if (res.status === 200 && res.data) {
        const session = sessions.get(res.data.session_id);
        if (session) {
            sendMessage(session, res.data.receiver, res.data.message);
        }
      }
    }).catch(err => console.log("Webhook error:", err.message));
  } catch {}
};

const deleteSession = (sessionId, isLegacy = false) => {
  const sessionName = (isLegacy ? "legacy_" : 'md_') + sessionId + (isLegacy ? ".json" : "");
  const storeFile = sessionId + "_store.json";
  const options = { force: true, recursive: true };

  // Borramos la carpeta de credenciales
  try {
      rmSync(sessionsDir(sessionName), options);
  } catch(e) {
      console.log("Error borrando sesión:", e.message);
  }

  // Intentamos borrar el store si existe (aunque ya no lo usamos)
  try { 
      rmSync(sessionsDir(storeFile), options); 
  } catch {}

  sessions.delete(sessionId);
  retries.delete(sessionId);
  setDeviceStatus(sessionId, 0); // 0 = desconectado
};

const getChatList = (sessionId, isLegacy = false) => {
  // Sin store en memoria, devolvemos array vacío para no romper la app
  return []; 
};

const isExists = async (session, jid, isGroup = false) => {
  try {
    let result;
    if (isGroup) {
      result = await session.groupMetadata(jid);
      return Boolean(result.id);
    }
    
    // En MD siempre devuelve array
    [result] = await session.onWhatsApp(jid);
    return result?.exists;
  } catch {
    return false;
  }
};

const sendMessage = async (session, jid, message, delayTime = 1000) => {
  try {
    await delay(parseInt(delayTime));
    return session.sendMessage(jid, message);
  } catch {
    return Promise.reject(null);
  }
};

const formatPhone = (phone) => {
  if (phone.endsWith("@s.whatsapp.net")) {
    return phone;
  }
  let formatted = phone.replace(/\D/g, '');
  return formatted += "@s.whatsapp.net";
};

const formatGroup = (group) => {
  if (group.endsWith("@g.us")) {
    return group;
  }
  let formatted = group.replace(/[^\d-]/g, '');
  return formatted += '@g.us';
};

const cleanup = () => {
  console.log("Running cleanup before exit.");
  // Nada que guardar sin Store
};

const init = () => {
  // Lee el directorio de sesiones para reconectar al iniciar el servidor
  readdir(sessionsDir(), (err, files) => {
    if (err) {
      throw err;
    }
    for (const file of files) {
      // Ignoramos archivos que no cumplan el patrón o sean stores
      if ((!file.startsWith("md_") && !file.startsWith("legacy_")) || file.endsWith('_store')) {
        continue;
      }
      
      // Extraemos ID. Ejemplo: md_12345.json -> 12345
      // NOTA: Aunque 'useMultiFileAuthState' crea carpetas, tu código original agregaba .json al nombre
      // Mantenemos esa lógica para que el replace funcione.
      const filename = file.replace('.json', ''); 
      const isLegacy = filename.split('_', 1)[0] !== 'md';
      const sessionId = filename.substring(isLegacy ? 7 : 3);
      
      createSession(sessionId, isLegacy);
    }
  });
};

export { 
    isSessionExists, 
    createSession, 
    getSession, 
    deleteSession, 
    getChatList, 
    isExists, 
    sendMessage, 
    formatPhone, 
    formatGroup, 
    cleanup, 
    init 
};