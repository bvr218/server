import 'dotenv/config'
import Fastify from 'fastify'
import cors from '@fastify/cors'
import formbody from '@fastify/formbody'
import sessionsRoute from './routes/sessionsRoute.js'
// Si tienes más rutas en routes.js, impórtalas aquí o regístralas de igual forma
// import routes from './routes.js' 
import { init, cleanup } from './whatsapp.js'

const host = process.env.WA_SERVER_HOST || '0.0.0.0'
const port = parseInt(process.env.WA_SERVER_PORT ?? 8000)

// Logger de fastify es genial para debugging
const fastify = Fastify({
    logger: true
})

// Plugins
fastify.register(cors)
fastify.register(formbody)

// Registrar Rutas
// Prefijo opcional, ajustalo a tu gusto. Si antes era '/', aquí lo dejamos en raíz.
fastify.register(sessionsRoute)
// Si migras el resto de tus rutas, haz: fastify.register(routes)

// Hook para inicializar WhatsApp al arrancar
const start = async () => {
    try {
        // Inicializamos sesiones guardadas
        init();
        
        await fastify.listen({ port: port, host: host })
        console.log(`Server is listening on http://${host}:${port}`)
    } catch (err) {
        fastify.log.error(err)
        process.exit(1)
    }
}

// Manejo graceful shutdown nativo
const closeSignals = ['SIGINT', 'SIGTERM'];
closeSignals.forEach((signal) => {
  process.on(signal, async () => {
    console.log(`Cerrando servidor (${signal})...`);
    cleanup();
    await fastify.close();
    process.exit(0);
  });
});

start();

export default fastify