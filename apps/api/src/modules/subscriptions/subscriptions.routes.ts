import { Router, Request, Response } from 'express'
import asyncHandler from 'express-async-handler'
import express from 'express'
import { SubscriptionsService } from './subscriptions.service'
import { authenticate } from '../../middlewares/auth'

const router = Router()

// GET /api/subscriptions/plans  — public
router.get('/plans', asyncHandler(async (_req: Request, res: Response) => {
  const plans = await SubscriptionsService.getPlans()
  res.json({ success: true, data: plans })
}))

// All routes below require auth
router.use(authenticate)

// GET /api/subscriptions/current
router.get('/current', asyncHandler(async (req: Request, res: Response) => {
  const sub = await SubscriptionsService.getCurrentSubscription(req.user!.id)
  res.json({ success: true, data: sub })
}))

// POST /api/subscriptions/checkout  { plan: 'basic' | 'pro' }
router.post('/checkout', asyncHandler(async (req: Request, res: Response) => {
  const { plan } = req.body
  if (!['basic', 'pro'].includes(plan)) {
    res.status(400).json({ success: false, error: { message: 'Invalid plan', code: 'INVALID_PLAN' } })
    return
  }
  const url = await SubscriptionsService.createCheckoutSession(req.user!.id, plan)
  res.json({ success: true, data: { url } })
}))

// POST /api/subscriptions/cancel
router.post('/cancel', asyncHandler(async (req: Request, res: Response) => {
  await SubscriptionsService.cancelSubscription(req.user!.id)
  res.json({ success: true })
}))

// POST /api/subscriptions/webhook  — raw body, no auth
router.post(
  '/webhook',
  express.raw({ type: 'application/json' }),
  asyncHandler(async (req: Request, res: Response) => {
    const sig = req.headers['stripe-signature'] as string
    await SubscriptionsService.handleWebhook(req.body as Buffer, sig)
    res.json({ received: true })
  })
)

export default router
