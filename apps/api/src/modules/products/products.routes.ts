import { Router, Request, Response } from 'express'
import asyncHandler from 'express-async-handler'
import { ProductsService } from './products.service'
import { AppError } from '../../utils/AppError'

const router = Router()

// GET /api/products/search?q=&zone_id=&category=&page=&limit=
router.get('/search', asyncHandler(async (req: Request, res: Response) => {
  const { q, zone_id, category, page, limit } = req.query
  const result = await ProductsService.search({
    q: q as string,
    zone_id: zone_id ? Number(zone_id) : undefined,
    category: category as string,
    page: page ? Number(page) : 1,
    limit: limit ? Math.min(Number(limit), 50) : 20,
  })
  res.json({ success: true, data: result })
}))

// GET /api/products/categories
router.get('/categories', asyncHandler(async (_req: Request, res: Response) => {
  const categories = await ProductsService.getCategories()
  res.json({ success: true, data: categories })
}))

// GET /api/products/:id
router.get('/:id', asyncHandler(async (req: Request, res: Response) => {
  const product = await ProductsService.findById(
    Number(req.params.id),
    req.query.zone_id ? Number(req.query.zone_id) : undefined
  )
  if (!product) throw new AppError('Product not found', 404, 'NOT_FOUND')
  res.json({ success: true, data: product })
}))

export default router
