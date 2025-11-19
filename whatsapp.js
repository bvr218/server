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

const sessionsDir = (sessionId = '') => {
  return join(__dirname, "sessions", sessionId ? sessionId : '');
};

const isSessionExists = (sessionId) => {
  return sessions.has(sessionId);
};

const shouldReconnect = (sessionId) => {
  let maxRetries = parseInt(process.env.MAX_RETRIES ?? 0);
  let attempts = retries.get(sessionId) ?? 0;
  maxRetries = maxRetries < 1 ? 1 : maxRetries;
  if (attempts < maxRetries) {
    ++attempts;
    console.log('Reconnecting...', { 'attempts': attempts, 'sessionId': sessionId });
    retries.set(sessionId, attempts);
    return true;
  }
  return false;
};

// reply param es opcional, usado cuando se crea sesion via HTTP request
const createSession = async (sessionId, isLegacy = false, reply = null) => {
  const sessionFileName = (isLegacy ? "legacy_" : "md_") + sessionId + (isLegacy ? ".json" : "");
  const logger = pino({ level: 'warn' });

  const { state, saveCreds } = await useMultiFileAuthState(sessionsDir(sessionFileName));
  const { version } = await fetchLatestBaileysVersion();
  
  console.log(`Creando sesión ${sessionId} usando v${version.join('.')}`);

  const sock = makeWASocket({
    version,
    auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
    },
    printQRInTerminal: false,
    logger: logger,
    browser: Browsers.ubuntu('Chrome'),
    generateHighQualityLinkPreview: true,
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

  sessions.set(sessionId, { ...sock, isLegacy });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("messages.upsert", async (chatUpdate) => {
    try {
      const msg = chatUpdate.messages[0];
      if (!msg.key.fromMe && chatUpdate.type === "notify") {
        if (msg.key.remoteJid === "status@broadcast") return;
        const webhookData = {
            remote_id: msg.key.remoteJid,
            sessionId: sessionId,
            message_id: msg.key.id,
            message: msg.message
        };
        sentWebHook(sessionId, webhookData);
      }
    } catch (err) {
        console.error("Error en messages.upsert:", err);
    }
  });

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    const statusCode = lastDisconnect?.error?.output?.statusCode;

    if (connection === "open") {
      retries.delete(sessionId);
      console.log(`Sesión ${sessionId} conectada exitosamente.`);
    }

    if (connection === "close") {
      if (statusCode === DisconnectReason.loggedOut || !shouldReconnect(sessionId)) {
        if (reply && !reply.sent) {
          response(reply, 500, false, "Unable to create session.");
        }
        if (statusCode === DisconnectReason.loggedOut) {
            deleteSession(sessionId, isLegacy);
        }
        return;
      }
      setTimeout(() => {
        createSession(sessionId, isLegacy, reply);
      }, statusCode === DisconnectReason.restartRequired ? 0 : parseInt(process.env.RECONNECT_INTERVAL ?? 3000));
    }

    if (qr) {
      if (reply && !reply.sent) {
        try {
          const qrImage = await toDataURL(qr);
          response(reply, 200, true, "QR code received, please scan the QR code...", { qr: qrImage });
        } catch {
          response(reply, 500, false, "Unable to create QR code.");
        }
      }
    }
  });
};

const getSession = (sessionId) => {
  return sessions.get(sessionId) ?? null;
};

const setDeviceStatus = (sessionId, status) => {
  const url = `${process.env.APP_URL}/api/set-device-status/${sessionId}/${status}`;
  try { axios.post(url).catch(() => {}); } catch {}
};

const sentWebHook = (sessionId, data) => {
  const url = `${process.env.APP_URL}/api/send-webhook/${sessionId}`;
  try {
    axios.post(url, {
      from: data.remote_id,
      message_id: data.message_id,
      message: data.message
    }).then(res => {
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
  try { rmSync(sessionsDir(sessionName), options); } catch {}
  try { rmSync(sessionsDir(storeFile), options); } catch {}
  sessions.delete(sessionId);
  retries.delete(sessionId);
  setDeviceStatus(sessionId, 0);
};

const getChatList = (sessionId, isLegacy = false) => { return []; };

const isExists = async (session, jid, isGroup = false) => {
  try {
    let result;
    if (isGroup) {
      result = await session.groupMetadata(jid);
      return Boolean(result.id);
    }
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
  if (phone.endsWith("@s.whatsapp.net")) return phone;
  let formatted = phone.replace(/\D/g, '');
  return formatted += "@s.whatsapp.net";
};

const formatGroup = (group) => {
  if (group.endsWith("@g.us")) return group;
  let formatted = group.replace(/[^\d-]/g, '');
  return formatted += '@g.us';
};

const cleanup = () => {
  console.log("Running cleanup before exit.");
  sessions.forEach((session, sessionId) => {
     // Aquí podrías cerrar sockets si fuera necesario
  });
};

const init = () => {
  readdir(sessionsDir(), (err, files) => {
    if (err) return; // throw err mataría el proceso, mejor solo loguear o ignorar
    for (const file of files) {
      if ((!file.startsWith("md_") && !file.startsWith("legacy_")) || file.endsWith('_store')) {
        continue;
      }
      const filename = file.replace('.json', ''); 
      const isLegacy = filename.split('_', 1)[0] !== 'md';
      const sessionId = filename.substring(isLegacy ? 7 : 3);
      createSession(sessionId, isLegacy);
    }
  });
};

export { 
    isSessionExists, createSession, getSession, deleteSession, 
    getChatList, isExists, sendMessage, formatPhone, formatGroup, 
    cleanup, init 
};