import 'dotenv/config'
import http from 'http'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import compression from 'compression'
import cookieParser from 'cookie-parser'
import morgan from 'morgan'
import passport from 'passport'

import { connectDB } from './config/database'
import { redis } from './config/redis'
import { logger } from './config/logger'
import { initPassport } from './config/passport'
import { createSocketServer } from './config/socket'
import { scheduleJobs } from './queues'
import { errorHandler } from './middlewares/errorHandler'
import { apiLimiter } from './middlewares/rateLimiter'

// Routes
import authRoutes from './modules/auth/auth.routes'
import usersRoutes from './modules/users/users.routes'
import productsRoutes from './modules/products/products.routes'
import zonesRoutes from './modules/stores/zones.routes'
import storesRoutes from './modules/stores/stores.routes'
import cartRoutes from './modules/cart/cart.routes'
import tokenRoutes from './modules/tokens/tokens.routes'
import subscriptionsRoutes from './modules/subscriptions/subscriptions.routes'
import adminRoutes from './modules/scraper/admin.routes'
import { createChatRouter } from './modules/chat/chat.routes'

async function bootstrap() {
  // ── DB + Redis ───────────────────────────────────────────────────────────────
  await connectDB()
  if (redis.status === 'wait') {
    await redis.connect()
  }

  // ── Express ──────────────────────────────────────────────────────────────────
  const app = express()
  const httpServer = http.createServer(app)
  const io = createSocketServer(httpServer)

  // ── Middleware ───────────────────────────────────────────────────────────────
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }))
  app.use(cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  }))
  app.use(compression())
  app.use(cookieParser())
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'))

  // Raw body for Stripe webhooks — must come BEFORE express.json()
  app.use('/api/subscriptions/webhook', express.raw({ type: 'application/json' }))

  app.use(express.json({ limit: '1mb' }))
  app.use(express.urlencoded({ extended: true }))

  // ── Passport ─────────────────────────────────────────────────────────────────
  initPassport()
  app.use(passport.initialize())

  // ── Rate limiter ─────────────────────────────────────────────────────────────
  app.use('/api', apiLimiter)

  // ── Health check ─────────────────────────────────────────────────────────────
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })

  // ── API Routes ───────────────────────────────────────────────────────────────
  app.use('/api/auth',          authRoutes)
  app.use('/api/users',         usersRoutes)
  app.use('/api/products',      productsRoutes)
  app.use('/api/zones',         zonesRoutes)
  app.use('/api/stores',        storesRoutes)
  app.use('/api/carts',         cartRoutes)
  app.use('/api/tokens',        tokenRoutes)
  app.use('/api/subscriptions', subscriptionsRoutes)
  app.use('/api/admin',         adminRoutes)
  app.use('/api/chat',          createChatRouter(io))

  // ── 404 ──────────────────────────────────────────────────────────────────────
  app.use((_req, res) => {
    res.status(404).json({ success: false, error: { message: 'Not found', code: 'NOT_FOUND' } })
  })

  // ── Error handler ─────────────────────────────────────────────────────────────
  app.use(errorHandler)

  // ── BullMQ jobs ──────────────────────────────────────────────────────────────
  if (process.env.NODE_ENV !== 'test') {
    await scheduleJobs()
    logger.info('BullMQ jobs scheduled')
  }

  // ── Start ─────────────────────────────────────────────────────────────────────
  const PORT = Number(process.env.PORT) || 3001
  httpServer.listen(PORT, () => {
    logger.info(`🚀 SmartCart API running on http://localhost:${PORT}`)
    logger.info(`   Environment: ${process.env.NODE_ENV || 'development'}`)
  })

  // ── Graceful shutdown ─────────────────────────────────────────────────────────
  const shutdown = async (signal: string) => {
    logger.info(`${signal} received — shutting down gracefully`)
    httpServer.close(async () => {
      await redis.quit()
      logger.info('HTTP server closed')
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 10_000)
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT',  () => shutdown('SIGINT'))
}

bootstrap().catch(err => {
  logger.error('Fatal startup error:', err)
  process.exit(1)
})
