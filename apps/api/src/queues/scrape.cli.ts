#!/usr/bin/env ts-node
import 'dotenv/config'
import { connectDB } from '../config/database'
import { SantaIsabelScraper } from '../scrapers/santaisabel.scraper'
import { JumboScraper } from '../scrapers/jumbo.scraper'
import { LiderScraper } from '../scrapers/lider.scraper'
import { logger } from '../config/logger'

const scrapers: Record<string, any> = {
  santaisabel: SantaIsabelScraper,
  jumbo: JumboScraper,
  lider: LiderScraper,
}

async function main() {
  const args = process.argv.slice(2)
  const chainArg = args.find(a => a.startsWith('--chain='))?.split('=')[1]
  const zoneArg  = args.find(a => a.startsWith('--zone='))?.split('=')[1]

  await connectDB()

  const slugs = chainArg ? [chainArg] : Object.keys(scrapers)
  const zoneId = zoneArg ? Number(zoneArg) : undefined

  for (const slug of slugs) {
    const ScraperClass = scrapers[slug]
    if (!ScraperClass) {
      logger.warn(`Unknown chain: ${slug}. Available: ${Object.keys(scrapers).join(', ')}`)
      continue
    }
    logger.info(`Running scraper: ${slug}${zoneId ? ` (zone ${zoneId})` : ''}`)
    try {
      const scraper = new ScraperClass()
      await scraper.run(zoneId)
    } catch (err) {
      logger.error(`Scraper ${slug} failed:`, err)
    }
  }

  process.exit(0)
}

main().catch(err => {
  logger.error('Fatal scrape error:', err)
  process.exit(1)
})
