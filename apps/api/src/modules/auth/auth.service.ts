import { QueryTypes } from 'sequelize'
import { db } from '../../config/database'
import { AppError } from '../../utils/AppError'
import { PasswordHelper } from './helpers/password.helper'
import { TokenHelper } from './helpers/token.helper'
import { User } from '../../types'

export class AuthService {
  static async register(email: string, password: string, name?: string): Promise<User> {
    const existing = await db.query<User>(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      { replacements: [email.toLowerCase()], type: QueryTypes.SELECT }
    )
    if (existing.length) throw new AppError('Email already registered', 409, 'EMAIL_EXISTS')

    const hashed = await PasswordHelper.hash(password)
    const [result] = await db.query(
      `INSERT INTO users (email, password, name, auth_provider) VALUES (?, ?, ?, 'local')`,
      { replacements: [email.toLowerCase(), hashed, name ?? null], type: QueryTypes.INSERT }
    ) as any

    const insertId = result as number

    // Create initial token balance
    const resetAt = new Date()
    resetAt.setMonth(resetAt.getMonth() + 1)
    await db.query(
      'INSERT INTO token_balances (user_id, balance, monthly_allowance, reset_at) VALUES (?, ?, ?, ?)',
      {
        replacements: [insertId, Number(process.env.FREE_MONTHLY_TOKENS) || 50,
          Number(process.env.FREE_MONTHLY_TOKENS) || 50, resetAt],
        type: QueryTypes.INSERT,
      }
    )

    const [user] = await db.query<User>(
      'SELECT id, email, name, zone_id, google_id, avatar_url, auth_provider FROM users WHERE id = ?',
      { replacements: [insertId], type: QueryTypes.SELECT }
    )
    return user
  }

  static async saveRefreshToken(userId: number, token: string): Promise<void> {
    const hash = TokenHelper.hashToken(token)
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    // Revoke old tokens for user (keep last 3 only — optional safety)
    await db.query(
      'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
      { replacements: [userId, hash, expiresAt], type: QueryTypes.INSERT }
    )
  }

  static async rotateRefreshToken(
    oldToken: string
  ): Promise<{ user: User; accessToken: string; refreshToken: string }> {
    const hash = TokenHelper.hashToken(oldToken)
    const [row] = await db.query<{ user_id: number; expires_at: Date; revoked: boolean }>(
      'SELECT user_id, expires_at, revoked FROM refresh_tokens WHERE token_hash = ? LIMIT 1',
      { replacements: [hash], type: QueryTypes.SELECT }
    )

    if (!row || row.revoked || new Date(row.expires_at) < new Date()) {
      throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH')
    }

    await db.query(
      'UPDATE refresh_tokens SET revoked = TRUE WHERE token_hash = ?',
      { replacements: [hash], type: QueryTypes.UPDATE }
    )

    const [user] = await db.query<User>(
      'SELECT id, email, name, zone_id, google_id, avatar_url, auth_provider FROM users WHERE id = ?',
      { replacements: [row.user_id], type: QueryTypes.SELECT }
    )

    const tokens = TokenHelper.signBoth(user)
    await this.saveRefreshToken(user.id, tokens.refreshToken)
    return { user, ...tokens }
  }

  static async revokeRefreshToken(token: string): Promise<void> {
    const hash = TokenHelper.hashToken(token)
    await db.query(
      'UPDATE refresh_tokens SET revoked = TRUE WHERE token_hash = ?',
      { replacements: [hash], type: QueryTypes.UPDATE }
    )
  }
}
