import { Router, Request, Response } from 'express'
import asyncHandler from 'express-async-handler'
import { QueryTypes } from 'sequelize'
import { db } from '../../config/database'

const router = Router()

// GET /api/stores/nearby?lat=&lng=&radius_km=&chain_id=
router.get('/nearby', asyncHandler(async (req: Request, res: Response) => {
  const { lat, lng, radius_km = process.env.STORES_NEARBY_RADIUS_KM || 15, chain_id } = req.query

  if (!lat || !lng) {
    res.status(400).json({ success: false, error: { message: 'lat and lng are required' } })
    return
  }

  const stores = await db.query(
    `SELECT s.id, s.name, s.address, sc.name AS chain_name, sc.slug AS chain_slug,
            sc.logo_url, sc.single_price_source,
       ROUND(
         6371 * ACOS(
           COS(RADIANS(:lat)) * COS(RADIANS(s.lat)) *
           COS(RADIANS(s.lng) - RADIANS(:lng)) +
           SIN(RADIANS(:lat)) * SIN(RADIANS(s.lat))
         ), 2
       ) AS distance_km
     FROM stores s
     JOIN store_chains sc ON sc.id = s.chain_id
     WHERE s.active = TRUE AND s.lat IS NOT NULL
       ${chain_id ? 'AND s.chain_id = :chain_id' : ''}
     HAVING distance_km <= :radius_km
     ORDER BY distance_km ASC`,
    {
      replacements: { lat: Number(lat), lng: Number(lng), radius_km: Number(radius_km), chain_id: chain_id ?? null },
      type: QueryTypes.SELECT,
    }
  )

  res.json({ success: true, data: stores })
}))

export default router
