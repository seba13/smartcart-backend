import { Router, Request, Response } from 'express'
import asyncHandler from 'express-async-handler'
import { Server as SocketServer } from 'socket.io'
import { ChatService } from './chat.service'
import { authenticate } from '../../middlewares/auth'
import { checkTokens } from '../tokens/tokens.service'
import { chatLimiter } from '../../middlewares/rateLimiter'

export function createChatRouter(io: SocketServer): Router {
  const router = Router()
  router.use(authenticate)

  // POST /api/chat/session
  router.post('/session', asyncHandler(async (req: Request, res: Response) => {
    const session = await ChatService.createSession(req.user!.id)
    res.status(201).json({ success: true, data: session })
  }))

  // POST /api/chat/message
  router.post('/message', chatLimiter, checkTokens, asyncHandler(async (req: Request, res: Response) => {
    const { session_id, message } = req.body
    if (!session_id || !message) {
      res.status(400).json({ success: false, error: { message: 'session_id and message required' } })
      return
    }
    // Fire async — response delivered via Socket.io
    ChatService.processMessage(Number(session_id), req.user!.id, message, io).catch(console.error)
    res.json({ success: true, data: { status: 'processing' } })
  }))

  // GET /api/chat/sessions
  router.get('/sessions', asyncHandler(async (req: Request, res: Response) => {
    const sessions = await ChatService.listSessions(req.user!.id)
    res.json({ success: true, data: sessions })
  }))

  // GET /api/chat/sessions/:id
  router.get('/sessions/:id', asyncHandler(async (req: Request, res: Response) => {
    const session = await ChatService.getSession(Number(req.params.id), req.user!.id)
    res.json({ success: true, data: session })
  }))

  return router
}
