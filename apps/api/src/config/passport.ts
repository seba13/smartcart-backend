import passport from 'passport'
import { jwtStrategy } from '../modules/auth/strategies/jwt.strategy'
import { localStrategy } from '../modules/auth/strategies/local.strategy'
import { googleStrategy } from '../modules/auth/strategies/google.strategy'

export function initPassport(): void {
  passport.use(jwtStrategy)
  passport.use(localStrategy)
  passport.use(googleStrategy)
}
