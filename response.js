const response = (reply, statusCode = 200, success = false, message = '', data = {}) => {
    reply.code(statusCode).send({
        success,
        message,
        data,
    })
}

export default response