import * as controller from './../controllers/groupsController.js'
import getMessages from './../controllers/getMessages.js'
import { isSessionExists } from './../whatsapp.js'
import response from './../response.js'

async function groupsRoute(fastify, options) {

    const validateSession = async (request, reply) => {
        const id = request.query.id;
        if (!id || !isSessionExists(id)) {
            return response(reply, 404, false, 'Session not found.')
        }
        request.sessionId = id;
    }

    const querySchema = {
        querystring: {
            type: 'object',
            required: ['id'],
            properties: {
                id: { type: 'string' }
            }
        }
    }

    const sendSchema = {
        querystring: querySchema.querystring,
        body: {
            type: 'object',
            required: ['receiver', 'message'],
            properties: {
                receiver: { type: 'string' },
                message: { type: ['object', 'string'] }
            }
        }
    }

    fastify.get('/', { schema: querySchema, preHandler: validateSession }, controller.getList)

    fastify.get('/:jid', { schema: querySchema, preHandler: validateSession }, getMessages)

    fastify.get('/meta/:jid', { schema: querySchema, preHandler: validateSession }, controller.getGroupMetaData)

    fastify.post('/send', { schema: sendSchema, preHandler: validateSession }, controller.send)
}

export default groupsRoute