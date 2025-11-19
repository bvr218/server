import sessionsRoute from './routes/sessionsRoute.js'
import chatsRoute from './routes/chatsRoute.js'
import groupsRoute from './routes/groupsRoute.js'
import response from './response.js'

async function router(fastify, options) {
    // Registramos las rutas con sus prefijos
    fastify.register(sessionsRoute, { prefix: '/sessions' })
    fastify.register(chatsRoute, { prefix: '/chats' })
    fastify.register(groupsRoute, { prefix: '/groups' })

    // Manejo de ruta no encontrada (404)
    fastify.setNotFoundHandler((request, reply) => {
        response(reply, 404, false, 'The requested url cannot be found.')
    })
}

export default router