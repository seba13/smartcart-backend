import jwt, { SignOptions } from 'jsonwebtoken'
import crypto from 'crypto'
import { JwtPayload } from '../../../types'

interface MinUser { id: number; email: string }

export class TokenHelper {
  static signAccess(user: MinUser): string {
    const opts: SignOptions = { expiresIn: (process.env.JWT_ACCESS_EXPIRES || '15m') as SignOptions['expiresIn'] }
    return jwt.sign(
      { sub: user.id, email: user.email },
      process.env.JWT_SECRET!,
      opts
    )
  }

  static signRefresh(user: MinUser): string {
    const opts: SignOptions = { expiresIn: (process.env.JWT_REFRESH_EXPIRES || '30d') as SignOptions['expiresIn'] }
    return jwt.sign(
      { sub: user.id },
      process.env.JWT_REFRESH_SECRET!,
      opts
    )
  }

  static signBoth(user: MinUser): { accessToken: string; refreshToken: string } {
    return {
      accessToken: this.signAccess(user),
      refreshToken: this.signRefresh(user),
    }
  }

  static verifyAccess(token: string): JwtPayload {
    return jwt.verify(token, process.env.JWT_SECRET!) as unknown as JwtPayload
  }

  static verifyRefresh(token: string): JwtPayload {
    return jwt.verify(token, process.env.JWT_REFRESH_SECRET!) as unknown as JwtPayload
  }

  static hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex')
  }
}
