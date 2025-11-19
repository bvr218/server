import * as controller from './../controllers/chatsController.js'
import getMessages from './../controllers/getMessages.js'
import { isSessionExists } from './../whatsapp.js'
import response from './../response.js'

async function chatsRoute(fastify, options) {

    // Middleware para validar que la sesión exista y obtener el ID
    const validateSession = async (request, reply) => {
        const id = request.query.id;
        if (!id || !isSessionExists(id)) {
            return response(reply, 404, false, 'Session not found.')
        }
        // Guardamos el ID en el request para usarlo en el controlador
        request.sessionId = id;
    }

    // Esquema común para requerir 'id' en la URL (?id=...)
    const querySchema = {
        querystring: {
            type: 'object',
            required: ['id'],
            properties: {
                id: { type: 'string' }
            }
        }
    }

    // Esquema para enviar mensajes
    const sendSchema = {
        querystring: querySchema.querystring,
        body: {
            type: 'object',
            required: ['receiver', 'message'],
            properties: {
                receiver: { type: 'string' },
                message: { type: ['object', 'string'] },
                delay: { type: 'number' }
            }
        }
    }

    fastify.get('/', { schema: querySchema, preHandler: validateSession }, controller.getList)

    fastify.get('/:jid', { schema: querySchema, preHandler: validateSession }, getMessages)

    fastify.post('/send', { schema: sendSchema, preHandler: validateSession }, controller.send)

    fastify.post('/send-bulk', { schema: querySchema, preHandler: validateSession }, controller.sendBulk)
}

export default chatsRoute