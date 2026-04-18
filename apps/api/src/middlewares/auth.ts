import { Request, Response, NextFunction } from 'express'
import passport from 'passport'
import { AppError } from '../utils/AppError'
import { User } from '../types'

export const authenticate = (req: Request, res: Response, next: NextFunction): void => {
  passport.authenticate('jwt', { session: false }, (err: Error, user: User | false) => {
    if (err) return next(err)
    if (!user) return next(new AppError('Unauthorized', 401, 'UNAUTHORIZED'))
    req.user = user
    next()
  })(req, res, next)
}

export const optionalAuth = (req: Request, res: Response, next: NextFunction): void => {
  passport.authenticate('jwt', { session: false }, (_err: Error, user: User | false) => {
    if (user) req.user = user
    next()
  })(req, res, next)
}
