import { Router, Request, Response } from 'express'
import asyncHandler from 'express-async-handler'
import { QueryTypes } from 'sequelize'
import { db } from '../../config/database'
import { Zone } from '../../types'

const router = Router()

// GET /api/zones  — all zones
router.get('/', asyncHandler(async (_req: Request, res: Response) => {
  const zones = await db.query<Zone>(
    'SELECT id, name, region, country FROM zones ORDER BY name ASC',
    { type: QueryTypes.SELECT }
  )
  res.json({ success: true, data: zones })
}))

// GET /api/zones/nearest?lat=&lng=
router.get('/nearest', asyncHandler(async (req: Request, res: Response) => {
  const { lat, lng } = req.query
  if (!lat || !lng) {
    res.status(400).json({ success: false, error: { message: 'lat and lng are required' } })
    return
  }

  const [zone] = await db.query<Zone & { distance_km: number }>(
    `SELECT id, name, region, country,
       ROUND(
         6371 * ACOS(
           COS(RADIANS(:lat)) * COS(RADIANS(lat)) *
           COS(RADIANS(lng) - RADIANS(:lng)) +
           SIN(RADIANS(:lat)) * SIN(RADIANS(lat))
         ), 2
       ) AS distance_km
     FROM zones
     WHERE lat IS NOT NULL AND lng IS NOT NULL
     ORDER BY distance_km ASC
     LIMIT 1`,
    { replacements: { lat: Number(lat), lng: Number(lng) }, type: QueryTypes.SELECT }
  )

  // Coordinates are NOT stored — privacy by design
  res.json({ success: true, data: zone ?? null })
}))

export default router
