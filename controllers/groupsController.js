"use strict";

import { getSession, getChatList, isExists, sendMessage, formatGroup } from './../whatsapp.js'
import response from './../response.js'

const getList = async (request, reply) => {
    return response(reply, 200, true, '', getChatList(request.sessionId, true))
}

const getGroupMetaData = async (request, reply) => {
    const session = getSession(request.sessionId)
    const { jid } = request.params

    try {
        const data = await session.groupMetadata(jid)

        if (!data.id) {
            return response(reply, 400, false, 'The group is not exists.')
        }

        response(reply, 200, true, '', data)
    } catch {
        response(reply, 500, false, 'Failed to get group metadata.')
    }
}

const send = async (request, reply) => {
    const session = getSession(request.sessionId)
    const receiver = formatGroup(request.body.receiver)
    const { message } = request.body

    try {
        const exists = await isExists(session, receiver, true)

        if (!exists) {
            return response(reply, 400, false, 'The group is not exists.')
        }

        await sendMessage(session, receiver, message)

        response(reply, 200, true, 'The message has been successfully sent.')
    } catch {
        response(reply, 500, false, 'Failed to send the message.')
    }
}

export { getList, getGroupMetaData, send }