import { QueryTypes } from 'sequelize'
import { db } from '../config/database'
import { ScrapedProduct } from '../types'
import { slugify } from '../utils/helpers'
import { logger } from '../config/logger'
import pLimit from 'p-limit'

export abstract class BaseScraper {
  abstract chainSlug: string
  abstract scrapeProducts(url: string): Promise<ScrapedProduct[]>

  async run(zoneId?: number): Promise<void> {
    const [chain] = await db.query<{
      id: number
      single_price_source: boolean
      master_scrape_url: string | null
    }>(
      'SELECT id, single_price_source, master_scrape_url FROM store_chains WHERE slug = ? AND active = TRUE',
      { replacements: [this.chainSlug], type: QueryTypes.SELECT }
    )

    if (!chain) {
      logger.warn(`Chain not found: ${this.chainSlug}`)
      return
    }

    if (chain.single_price_source) {
      // ── Modelo precio único ────────────────────────────────────────────
      logger.info(`[${this.chainSlug}] Scraping single price source: ${chain.master_scrape_url}`)
      const products = await this.scrapeProducts(chain.master_scrape_url!)

      // Use sentinel store (first active store of the chain)
      const [sentinel] = await db.query<{ id: number }>(
        'SELECT id FROM stores WHERE chain_id = ? AND active = TRUE ORDER BY id ASC LIMIT 1',
        { replacements: [chain.id], type: QueryTypes.SELECT }
      )
      if (!sentinel) {
        logger.warn(`[${this.chainSlug}] No sentinel store found`)
        return
      }

      await this.upsertPrices(products, sentinel.id)
      await db.query(
        'UPDATE stores SET last_scraped_at = NOW() WHERE id = ?',
        { replacements: [sentinel.id], type: QueryTypes.UPDATE }
      )
      logger.info(`[${this.chainSlug}] Upserted ${products.length} prices`)
    } else {
      // ── Modelo precio por sucursal ─────────────────────────────────────
      const stores = await db.query<{ id: number; scrape_url: string; name: string }>(
        `SELECT id, scrape_url, name FROM stores
         WHERE chain_id = ? AND active = TRUE AND scrape_url IS NOT NULL
         ${zoneId ? 'AND zone_id = ?' : ''}`,
        { replacements: zoneId ? [chain.id, zoneId] : [chain.id], type: QueryTypes.SELECT }
      )

      const limit = pLimit(Number(process.env.SCRAPER_CONCURRENCY) || 2)
      await Promise.all(
        stores.map(store =>
          limit(async () => {
            logger.info(`[${this.chainSlug}] Scraping store: ${store.name}`)
            try {
              const products = await this.scrapeProducts(store.scrape_url)
              await this.upsertPrices(products, store.id)
              await db.query(
                'UPDATE stores SET last_scraped_at = NOW() WHERE id = ?',
                { replacements: [store.id], type: QueryTypes.UPDATE }
              )
              logger.info(`[${this.chainSlug}] Store ${store.name}: ${products.length} products`)
            } catch (err) {
              logger.error(`[${this.chainSlug}] Failed to scrape ${store.name}:`, err)
            }
          })
        )
      )
    }
  }

  protected async upsertPrices(products: ScrapedProduct[], storeId: number): Promise<void> {
    for (const p of products) {
      // Ensure product exists
      const slug = slugify(p.name)
      let [product] = await db.query<{ id: number }>(
        'SELECT id FROM products WHERE slug = ? LIMIT 1',
        { replacements: [slug], type: QueryTypes.SELECT }
      )

      if (!product) {
        const [result] = await db.query(
          `INSERT INTO products (name, slug, category, brand, unit, unit_size, image_url)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          {
            replacements: [p.name, slug, p.category ?? null, p.brand ?? null,
              p.unit ?? null, p.unit_size ?? null, p.image_url ?? null],
            type: QueryTypes.INSERT,
          }
        ) as any
        product = { id: result as number }
      }

      // Insert new price record (idempotent: always append, never overwrite history)
      await db.query(
        `INSERT INTO prices (product_id, store_id, price, original_price, in_stock)
         VALUES (?, ?, ?, ?, ?)`,
        {
          replacements: [product.id, storeId, p.price, p.original_price ?? null, p.in_stock],
          type: QueryTypes.INSERT,
        }
      )
    }
  }

  protected async delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  protected randomDelay(min = 1000, max = 3000): Promise<void> {
    return this.delay(Math.random() * (max - min) + min)
  }
}
