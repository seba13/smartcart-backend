import { Router, Request, Response } from 'express'
import asyncHandler from 'express-async-handler'
import { triggerScrape, scrapeQueue } from '../../queues'
import { authenticate } from '../../middlewares/auth'
import { AppError } from '../../utils/AppError'
import { logger } from '../../config/logger'

const router = Router()

// Simple admin guard: check for admin email or env-based key
const adminGuard = (req: Request, _res: Response, next: Function) => {
  const adminKey = req.headers['x-admin-key']
  const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim())

  if (adminKey === process.env.ADMIN_SECRET_KEY) return next()
  if (req.user && adminEmails.includes((req.user as Express.User).email)) return next()

  throw new AppError('Forbidden', 403, 'FORBIDDEN')
}

router.use(authenticate, adminGuard)

// POST /api/admin/scrape/trigger
router.post('/scrape/trigger', asyncHandler(async (req: Request, res: Response) => {
  const { zone_id, chain_slug } = req.body
  const jobIds = await triggerScrape(chain_slug, zone_id ? Number(zone_id) : undefined)
  logger.info(`[admin] Manual scrape triggered: chains=${chain_slug ?? 'all'} zone=${zone_id ?? 'all'} jobs=${jobIds.join(',')}`)
  res.json({ success: true, data: { job_ids: jobIds } })
}))

// GET /api/admin/scrape/status
router.get('/scrape/status', asyncHandler(async (_req: Request, res: Response) => {
  const [waiting, active, completed, failed, delayed] = await Promise.all([
    scrapeQueue.getWaitingCount(),
    scrapeQueue.getActiveCount(),
    scrapeQueue.getCompletedCount(),
    scrapeQueue.getFailedCount(),
    scrapeQueue.getDelayedCount(),
  ])
  res.json({ success: true, data: { waiting, active, completed, failed, delayed } })
}))

// GET /api/admin/scrape/logs
router.get('/scrape/logs', asyncHandler(async (req: Request, res: Response) => {
  const limit = Number(req.query.limit) || 20
  const [jobs, failedJobs] = await Promise.all([
    scrapeQueue.getJobs(['completed'], 0, limit - 1),
    scrapeQueue.getJobs(['failed'], 0, limit - 1),
  ])

  const logs = [
    ...jobs.map(j => ({ id: j.id, name: j.name, status: 'completed', data: j.data, finishedOn: j.finishedOn as number | undefined })),
    ...failedJobs.map(j => ({ id: j.id, name: j.name, status: 'failed', data: j.data, finishedOn: undefined as number | undefined, failedReason: j.failedReason })),
  ].sort((a, b) => (b.finishedOn ?? 0) - (a.finishedOn ?? 0)).slice(0, limit)

  res.json({ success: true, data: logs })
}))

export default router
