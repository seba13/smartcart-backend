import { Queue, Worker, Job } from 'bullmq'
import { redis } from '../config/redis'
import { logger } from '../config/logger'
import { SantaIsabelScraper } from '../scrapers/santaisabel.scraper'
import { JumboScraper } from '../scrapers/jumbo.scraper'
import { LiderScraper } from '../scrapers/lider.scraper'
import { TokensService } from '../modules/tokens/tokens.service'
import { QueryTypes } from 'sequelize'
import { db } from '../config/database'

// ── Queue definitions ─────────────────────────────────────────────────────────

export const scrapeQueue = new Queue('scrape', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 60_000 },
    removeOnComplete: 100,
    removeOnFail: 200,
  },
})

export const tokenResetQueue = new Queue('token-reset', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'fixed', delay: 30_000 },
    removeOnComplete: 50,
  },
})

// ── Scraper registry ───────────────────────────────────────────────────────────

const scraperRegistry: Record<string, () => InstanceType<typeof import('../scrapers/base.scraper').BaseScraper>> = {
  santaisabel: () => new SantaIsabelScraper(),
  jumbo: () => new JumboScraper(),
  lider: () => new LiderScraper(),
}

// ── Scrape worker ──────────────────────────────────────────────────────────────

export const scrapeWorker = new Worker(
  'scrape',
  async (job: Job<{ chain_slug: string; zone_id?: number }>) => {
    const { chain_slug, zone_id } = job.data
    logger.info(`[scrape-worker] Starting job: chain=${chain_slug} zone=${zone_id ?? 'all'}`)

    const scraperFactory = scraperRegistry[chain_slug]
    if (!scraperFactory) throw new Error(`Unknown chain: ${chain_slug}`)

    const scraper = scraperFactory()
    await scraper.run(zone_id)

    logger.info(`[scrape-worker] Completed: chain=${chain_slug}`)
  },
  {
    connection: redis,
    concurrency: 1,
  }
)

// ── Token reset worker ────────────────────────────────────────────────────────

export const tokenResetWorker = new Worker(
  'token-reset',
  async (_job: Job) => {
    logger.info('[token-reset-worker] Resetting monthly token balances...')

    const users = await db.query<{ user_id: number; monthly_allowance: number }>(
      'SELECT user_id, monthly_allowance FROM token_balances WHERE reset_at <= NOW()',
      { type: QueryTypes.SELECT }
    )

    for (const user of users) {
      const nextReset = new Date()
      nextReset.setMonth(nextReset.getMonth() + 1)

      await db.query(
        `UPDATE token_balances
         SET balance = monthly_allowance, reset_at = ?
         WHERE user_id = ?`,
        { replacements: [nextReset, user.user_id], type: QueryTypes.UPDATE }
      )

      await db.query(
        `INSERT INTO token_transactions (user_id, amount, type, description)
         VALUES (?, ?, 'reset', 'Monthly token reset')`,
        { replacements: [user.user_id, user.monthly_allowance], type: QueryTypes.INSERT }
      )
    }

    logger.info(`[token-reset-worker] Reset balances for ${users.length} users`)
  },
  { connection: redis }
)

// ── Worker event handlers ─────────────────────────────────────────────────────

scrapeWorker.on('completed', job => {
  logger.info(`[scrape-worker] Job ${job.id} completed`)
})
scrapeWorker.on('failed', (job, err) => {
  logger.error(`[scrape-worker] Job ${job?.id} failed:`, err)
})

tokenResetWorker.on('completed', job => {
  logger.info(`[token-reset-worker] Job ${job.id} completed`)
})

// ── Schedule recurring jobs ───────────────────────────────────────────────────

export async function scheduleJobs(): Promise<void> {
  const scrapeCron = process.env.SCRAPE_CRON || '0 6 * * *'
  const tokenCron = process.env.TOKEN_RESET_CRON || '0 0 1 * *'

  // Remove old repeatable jobs before re-scheduling
  const repeatables = await scrapeQueue.getRepeatableJobs()
  for (const job of repeatables) {
    await scrapeQueue.removeRepeatableByKey(job.key)
  }

  // Schedule all chains
  for (const slug of Object.keys(scraperRegistry)) {
    await scrapeQueue.add(
      `scrape-${slug}`,
      { chain_slug: slug },
      { repeat: { pattern: scrapeCron } }
    )
    logger.info(`Scheduled scrape for ${slug}: ${scrapeCron}`)
  }

  // Token reset
  const tokenRepeatables = await tokenResetQueue.getRepeatableJobs()
  for (const job of tokenRepeatables) {
    await tokenResetQueue.removeRepeatableByKey(job.key)
  }
  await tokenResetQueue.add(
    'monthly-token-reset',
    {},
    { repeat: { pattern: tokenCron } }
  )
  logger.info(`Scheduled token reset: ${tokenCron}`)
}

// ── Manual trigger helper ─────────────────────────────────────────────────────

export async function triggerScrape(chainSlug?: string, zoneId?: number): Promise<string[]> {
  const slugs = chainSlug ? [chainSlug] : Object.keys(scraperRegistry)
  const jobIds: string[] = []

  for (const slug of slugs) {
    const job = await scrapeQueue.add(
      `manual-${slug}-${Date.now()}`,
      { chain_slug: slug, zone_id: zoneId },
      { priority: 1 }
    )
    jobIds.push(job.id!)
  }

  return jobIds
}
