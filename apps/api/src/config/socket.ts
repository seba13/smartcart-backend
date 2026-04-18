import { Server as HttpServer } from 'http'
import { Server as SocketServer } from 'socket.io'
import { TokenHelper } from '../modules/auth/helpers/token.helper'
import { logger } from '../config/logger'

export function createSocketServer(httpServer: HttpServer): SocketServer {
  const io = new SocketServer(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || 'http://localhost:5173',
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  })

  // Auth middleware for socket connections
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(' ')[1]
    if (!token) return next(new Error('Authentication required'))

    try {
      const payload = TokenHelper.verifyAccess(token)
      socket.data.userId = payload.sub
      next()
    } catch {
      next(new Error('Invalid token'))
    }
  })

  io.on('connection', (socket) => {
    const userId = socket.data.userId
    logger.info(`[socket] User ${userId} connected (${socket.id})`)

    // Join personal room
    socket.join(`user:${userId}`)

    // Join chat session room on request
    socket.on('chat:join', (sessionId: number) => {
      socket.join(`session:${sessionId}`)
      logger.debug(`[socket] User ${userId} joined session:${sessionId}`)
    })

    socket.on('chat:leave', (sessionId: number) => {
      socket.leave(`session:${sessionId}`)
    })

    socket.on('disconnect', () => {
      logger.info(`[socket] User ${userId} disconnected`)
    })
  })

  return io
}
