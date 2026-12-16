import { FastifyInstance, FastifyError } from 'fastify'

export async function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    app.log.error(error)

    // Zod 验证错误
    if (error.validation) {
      return reply.status(400).send({
        success: false,
        error: 'Validation failed',
        details: error.message,
      })
    }

    // 自定义状态码
    const statusCode = error.statusCode || 500

    return reply.status(statusCode).send({
      success: false,
      error: error.message || 'Internal server error',
      ...(process.env.NODE_ENV === 'development' && { stack: error.stack }),
    })
  })

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      success: false,
      error: `Route ${request.method} ${request.url} not found`,
    })
  })
}
