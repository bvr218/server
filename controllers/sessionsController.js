import { isSessionExists, createSession, getSession, deleteSession } from './../whatsapp.js'
import response from './../response.js'
import * as fs from 'fs';

const find = async (request, reply) => {
    response(reply, 200, true, 'Session found.')
}

const status = async (request, reply) => {
    const sessionId = request.params.id;
    const session = getSession(sessionId);

    

    if (!session) {
        return response(reply, 404, false, 'Session not found');
    }

    fs.readFile(`sessions/md_${sessionId}/creds.json`, function (err, data) {
        if (err) {
            const states = ['connecting', 'connected', 'disconnecting', 'disconnected']
            let state = states[session.ws.readyState]
            state = state === 'connected' && typeof (session.isLegacy ? session.state.legacy.user : session.user) !== 'undefined'
                    ? 'authenticated' : state
            
            response(reply, 200, true, '', { status: state, valid_session: false })
        } else {
            const states = ['connecting', 'connected', 'disconnecting', 'disconnected']
            let state = states[session.ws.readyState]
            state = state === 'connected' && typeof (session.isLegacy ? session.state.legacy.user : session.user) !== 'undefined'
                    ? 'authenticated' : state

            let userdata = JSON.parse(data);
            response(reply, 200, true, '', { status: state, valid_session: true, userinfo: userdata.me })
        }
    });
}

const add = async (request, reply) => {
    const { id, isLegacy } = request.body

    if (isSessionExists(id)) {
        return response(reply, 409, false, 'Session already exists, please use another id.')
    }
    // createSession se encarga de responder cuando el QR o error ocurra
    await createSession(id, isLegacy === 'true' || isLegacy === true, reply)
}

const del = async (request, reply) => {
    const { id } = request.params
    const session = getSession(id)
    
    if (!session) {
        return response(reply, 404, false, 'Session not found')
    }

    try {
        await session.logout()
    } catch {
    } finally {
        deleteSession(id, session.isLegacy)
    }

    response(reply, 200, true, 'The session has been successfully deleted.')
}

export { find, status, add, del }