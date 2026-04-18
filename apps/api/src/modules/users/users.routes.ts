import { Router, Request, Response } from 'express'
import asyncHandler from 'express-async-handler'
import { QueryTypes } from 'sequelize'
import { z } from 'zod'
import { db } from '../../config/database'
import { authenticate } from '../../middlewares/auth'
import { AppError } from '../../utils/AppError'

const router = Router()
router.use(authenticate)

const updateSchema = z.object({
  name: z.string().min(2).optional(),
  zone_id: z.number().int().positive().optional(),
})

// GET /api/users/me  — alias with more data than auth/me
router.get('/me', asyncHandler(async (req: Request, res: Response) => {
  const [user] = await db.query(
    `SELECT u.id, u.email, u.name, u.avatar_url, u.auth_provider, u.created_at,
            z.id AS zone_id, z.name AS zone_name, z.region AS zone_region,
            tb.balance AS token_balance, tb.monthly_allowance AS token_allowance,
            sp.name AS plan_name, sp.display_name AS plan_display
     FROM users u
     LEFT JOIN zones z ON z.id = u.zone_id
     LEFT JOIN token_balances tb ON tb.user_id = u.id
     LEFT JOIN user_subscriptions us ON us.user_id = u.id AND us.status = 'active'
     LEFT JOIN subscription_plans sp ON sp.id = us.plan_id
     WHERE u.id = ?
     ORDER BY us.created_at DESC LIMIT 1`,
    { replacements: [req.user!.id], type: QueryTypes.SELECT }
  )
  if (!user) throw new AppError('User not found', 404, 'NOT_FOUND')
  res.json({ success: true, data: user })
}))

// PATCH /api/users/me
router.patch('/me', asyncHandler(async (req: Request, res: Response) => {
  const data = updateSchema.parse(req.body)
  if (Object.keys(data).length === 0) {
    res.status(400).json({ success: false, error: { message: 'No fields to update' } })
    return
  }

  if (data.zone_id) {
    const [zone] = await db.query('SELECT id FROM zones WHERE id = ?', {
      replacements: [data.zone_id], type: QueryTypes.SELECT,
    })
    if (!zone) throw new AppError('Zone not found', 404, 'NOT_FOUND')
  }

  const fields = Object.keys(data).map(k => `${k} = ?`).join(', ')
  await db.query(
    `UPDATE users SET ${fields} WHERE id = ?`,
    { replacements: [...Object.values(data), req.user!.id], type: QueryTypes.UPDATE }
  )

  res.json({ success: true })
}))

export default router
