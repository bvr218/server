import * as controller from './../controllers/sessionsController.js'
import { isSessionExists } from './../whatsapp.js'
import response from './../response.js'

// Middleware "preHandler" para validar que la sesión exista
const validateSession = async (request, reply) => {
    const id = request.params.id;
    if (!isSessionExists(id)) {
        response(reply, 404, false, 'Session not found.')
        // Detenemos la ejecución lanzando un error o retornando, Fastify manejará la respuesta
        return reply; 
    }
}

async function sessionsRoute(fastify, options) {
    
    // Schema para validar el body en /add
    const addSessionSchema = {
        body: {
            type: 'object',
            required: ['id', 'isLegacy'],
            properties: {
                id: { type: 'string' },
                isLegacy: { type: ['boolean', 'string'] }
            }
        }
    }

    fastify.get('/find/:id', { preHandler: validateSession }, controller.find);

    fastify.get('/status/:id', { preHandler: validateSession }, controller.status);

    fastify.post('/add', { schema: addSessionSchema }, controller.add);

    fastify.delete('/delete/:id', { preHandler: validateSession }, controller.del);
}

export default sessionsRoute