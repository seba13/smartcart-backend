import { Router, Request, Response } from 'express'
import asyncHandler from 'express-async-handler'
import { TokensService } from './tokens.service'
import { authenticate } from '../../middlewares/auth'

const router = Router()
router.use(authenticate)

router.get('/balance', asyncHandler(async (req: Request, res: Response) => {
  const balance = await TokensService.getBalance(req.user!.id)
  res.json({ success: true, data: balance })
}))

router.get('/transactions', asyncHandler(async (req: Request, res: Response) => {
  const page = req.query.page ? Number(req.query.page) : 1
  const txns = await TokensService.getTransactions(req.user!.id, page)
  res.json({ success: true, data: txns })
}))

export default router
