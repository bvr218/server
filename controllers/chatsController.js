import { getSession, getChatList, isExists, sendMessage, formatPhone } from './../whatsapp.js'
import response from './../response.js'

const getList = async (request, reply) => {
    // Usamos request.sessionId que definimos en el middleware de la ruta
    return response(reply, 200, true, '', getChatList(request.sessionId))
}

const send = async (request, reply) => {
    const session = getSession(request.sessionId)
    const receiver = formatPhone(request.body.receiver)
    const delay = request.body.delay
    const { message } = request.body

    try {
        const exists = await isExists(session, receiver)

        if (!exists) {
            return response(reply, 400, false, 'The receiver number is not exists.')
        }
        
        await sendMessage(session, receiver, message, delay)

        response(reply, 200, true, 'The message has been successfully sent.')
    } catch (e) {
        response(reply, 500, false, 'Failed to send the message.')
    }
}

const sendBulk = async (request, reply) => {
    const session = getSession(request.sessionId)
    const errors = []

    // Iterar sobre el array del body
    for (const [key, data] of request.body.entries()) {
        let { receiver, message, delay } = data

        if (!receiver || !message) {
            errors.push(key)
            continue
        }

        if (!delay || isNaN(delay)) {
            delay = 1000
        }

        receiver = formatPhone(receiver)

        try {
            const exists = await isExists(session, receiver)
            if (!exists) {
                errors.push(key)
                continue
            }
            await sendMessage(session, receiver, message, delay)
        } catch {
            errors.push(key)
        }
    }

    if (errors.length === 0) {
        return response(reply, 200, true, 'All messages has been successfully sent.')
    }

    const isAllFailed = errors.length === request.body.length

    response(
        reply,
        isAllFailed ? 500 : 200,
        !isAllFailed,
        isAllFailed ? 'Failed to send all messages.' : 'Some messages has been successfully sent.',
        { errors }
    )
}

export { getList, send, sendBulk }