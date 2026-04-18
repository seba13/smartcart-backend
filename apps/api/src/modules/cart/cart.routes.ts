import { Router, Request, Response } from 'express'
import asyncHandler from 'express-async-handler'
import { z } from 'zod'
import { CartService } from './cart.service'
import { CartOptimizerService } from './cart.optimizer'
import { authenticate } from '../../middlewares/auth'

const router = Router()
router.use(authenticate)

const optimizeSchema = z.object({
  zone_id: z.number(),
  budget: z.number().positive(),
  optimization_mode: z.enum(['single_store', 'multi_store']).default('single_store'),
  items: z.array(z.object({
    product_id: z.number(),
    quantity: z.number().int().positive(),
    priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  })),
})

// GET /api/carts/quota
router.get('/quota', asyncHandler(async (req: Request, res: Response) => {
  const quota = await CartService.getQuota(req.user!.id)
  res.json({ success: true, data: quota })
}))

// POST /api/carts/optimize (standalone, no saved cart)
router.post('/optimize', asyncHandler(async (req: Request, res: Response) => {
  const data = optimizeSchema.parse(req.body)
  const result = await CartOptimizerService.optimize(data)
  res.json({ success: true, data: result })
}))

// GET /api/carts
router.get('/', asyncHandler(async (req: Request, res: Response) => {
  const carts = await CartService.listCarts(req.user!.id)
  res.json({ success: true, data: carts })
}))

// POST /api/carts
router.post('/', asyncHandler(async (req: Request, res: Response) => {
  const cart = await CartService.createCart(req.user!.id, req.body)
  res.status(201).json({ success: true, data: cart })
}))

// GET /api/carts/:id
router.get('/:id', asyncHandler(async (req: Request, res: Response) => {
  const cart = await CartService.getCart(Number(req.params.id), req.user!.id)
  res.json({ success: true, data: cart })
}))

// PATCH /api/carts/:id
router.patch('/:id', asyncHandler(async (req: Request, res: Response) => {
  const cart = await CartService.updateCart(Number(req.params.id), req.user!.id, req.body)
  res.json({ success: true, data: cart })
}))

// DELETE /api/carts/:id
router.delete('/:id', asyncHandler(async (req: Request, res: Response) => {
  await CartService.deleteCart(Number(req.params.id), req.user!.id)
  res.json({ success: true })
}))

// GET /api/carts/:id/items
router.get('/:id/items', asyncHandler(async (req: Request, res: Response) => {
  const items = await CartService.getCartItems(Number(req.params.id), req.user!.id)
  res.json({ success: true, data: items })
}))

// POST /api/carts/:id/items
router.post('/:id/items', asyncHandler(async (req: Request, res: Response) => {
  await CartService.addItem(Number(req.params.id), req.user!.id, req.body)
  res.status(201).json({ success: true })
}))

// PATCH /api/carts/:id/items/:itemId
router.patch('/:id/items/:itemId', asyncHandler(async (req: Request, res: Response) => {
  await CartService.updateItem(Number(req.params.id), req.user!.id, Number(req.params.itemId), req.body)
  res.json({ success: true })
}))

// DELETE /api/carts/:id/items/:itemId
router.delete('/:id/items/:itemId', asyncHandler(async (req: Request, res: Response) => {
  await CartService.removeItem(Number(req.params.id), req.user!.id, Number(req.params.itemId))
  res.json({ success: true })
}))

// POST /api/carts/:id/optimize
router.post('/:id/optimize', asyncHandler(async (req: Request, res: Response) => {
  const data = optimizeSchema.parse(req.body)
  const result = await CartService.optimizeCart(Number(req.params.id), req.user!.id, data)
  res.json({ success: true, data: result })
}))

export default router
