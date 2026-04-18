import { Router } from 'express'
import passport from 'passport'
import { register, login, refresh, logout, me, googleCallback } from './auth.controller'
import { authenticate } from '../../middlewares/auth'
import { authLimiter } from '../../middlewares/rateLimiter'

const router = Router()

router.post('/register', authLimiter, register)
router.post('/login',    authLimiter, login)
router.post('/refresh',  refresh)
router.post('/logout',   logout)
router.get('/me',        authenticate, me)

// Google OAuth
router.get('/google',
  passport.authenticate('google', { scope: ['profile', 'email'], session: false })
)
router.get('/google/callback',
  passport.authenticate('google', { session: false, failureRedirect: `${process.env.FRONTEND_URL}/login?error=google` }),
  googleCallback
)

export default router
