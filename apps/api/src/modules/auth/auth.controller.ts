import asyncHandler from 'express-async-handler'
import { Request, Response, NextFunction } from 'express'
import passport from 'passport'
import { z } from 'zod'
import { AuthService } from './auth.service'
import { TokenHelper } from './helpers/token.helper'
import { AppError } from '../../utils/AppError'
import { User } from '../../types'

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(2).optional(),
})

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  maxAge: 30 * 24 * 60 * 60 * 1000,
}

export const register = asyncHandler(async (req: Request, res: Response) => {
  const { email, password, name } = registerSchema.parse(req.body)
  const user = await AuthService.register(email, password, name)
  const { accessToken, refreshToken } = TokenHelper.signBoth(user)
  await AuthService.saveRefreshToken(user.id, refreshToken)
  res.cookie('refreshToken', refreshToken, COOKIE_OPTS)
  res.status(201).json({ success: true, data: { accessToken, user } })
})

export const login = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  passport.authenticate('local', { session: false }, (err: Error, user: User | false, info: any) => {
    if (err) return next(err)
    if (!user) return next(new AppError(info?.message || 'Invalid credentials', 401, 'INVALID_CREDENTIALS'))

    const { accessToken, refreshToken } = TokenHelper.signBoth(user)
    AuthService.saveRefreshToken(user.id, refreshToken).catch(next)
    res.cookie('refreshToken', refreshToken, COOKIE_OPTS)
    res.json({ success: true, data: { accessToken, user } })
  })(req, res, next)
})

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const token = req.cookies?.refreshToken
  if (!token) throw new AppError('No refresh token', 401, 'NO_REFRESH_TOKEN')
  const { user, accessToken, refreshToken } = await AuthService.rotateRefreshToken(token)
  res.cookie('refreshToken', refreshToken, COOKIE_OPTS)
  res.json({ success: true, data: { accessToken, user } })
})

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const token = req.cookies?.refreshToken
  if (token) await AuthService.revokeRefreshToken(token)
  res.clearCookie('refreshToken')
  res.json({ success: true })
})

export const me = asyncHandler(async (req: Request, res: Response) => {
  res.json({ success: true, data: req.user })
})

export const googleCallback = asyncHandler(async (req: Request, res: Response) => {
  const user = req.user as User
  const { accessToken, refreshToken } = TokenHelper.signBoth(user)
  await AuthService.saveRefreshToken(user.id, refreshToken)
  res.cookie('refreshToken', refreshToken, COOKIE_OPTS)
  res.redirect(`${process.env.FRONTEND_URL}/auth/callback?token=${accessToken}`)
})
