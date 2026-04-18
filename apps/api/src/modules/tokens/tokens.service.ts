import { Request, Response, NextFunction } from 'express'
import { QueryTypes } from 'sequelize'
import { db } from '../../config/database'
import { AppError } from '../../utils/AppError'

export interface TokenBalance {
  balance: number
  monthly_allowance: number
  reset_at: Date
}

export class TokensService {
  static async getBalance(userId: number): Promise<TokenBalance | null> {
    const [row] = await db.query<TokenBalance>(
      'SELECT balance, monthly_allowance, reset_at FROM token_balances WHERE user_id = ?',
      { replacements: [userId], type: QueryTypes.SELECT }
    )
    return row ?? null
  }

  static async debit(userId: number, amount: number, chatMessageId?: number, modelTokensUsed?: number): Promise<void> {
    await db.query(
      'UPDATE token_balances SET balance = GREATEST(0, balance - ?) WHERE user_id = ?',
      { replacements: [amount, userId], type: QueryTypes.UPDATE }
    )
    await db.query(
      `INSERT INTO token_transactions (user_id, amount, type, chat_message_id, model_tokens_used, description)
       VALUES (?, ?, 'debit', ?, ?, 'Chat message')`,
      { replacements: [userId, -amount, chatMessageId ?? null, modelTokensUsed ?? null], type: QueryTypes.INSERT }
    )
  }

  static async getTransactions(userId: number, page = 1, limit = 20) {
    const offset = (page - 1) * limit
    return db.query(
      `SELECT id, amount, type, description, model_tokens_used, created_at
       FROM token_transactions WHERE user_id = ?
       ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      { replacements: [userId, limit, offset], type: QueryTypes.SELECT }
    )
  }
}

export const checkTokens = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = req.user!.id

    // Pro plan users are exempt
    const [sub] = await db.query<{ plan_name: string }>(
      `SELECT sp.name AS plan_name FROM user_subscriptions us
       JOIN subscription_plans sp ON sp.id = us.plan_id
       WHERE us.user_id = ? AND us.status = 'active' ORDER BY us.created_at DESC LIMIT 1`,
      { replacements: [userId], type: QueryTypes.SELECT }
    )
    if (sub?.plan_name === 'pro') return next()

    const balance = await TokensService.getBalance(userId)
    if (!balance || balance.balance <= 0) {
      throw new AppError('Insufficient tokens. Please upgrade your plan.', 402, 'INSUFFICIENT_TOKENS')
    }
    next()
  } catch (err) {
    next(err)
  }
}
