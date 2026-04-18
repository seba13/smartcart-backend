import { BaseScraper } from './base.scraper'
import { ScrapedProduct } from '../types'
import { logger } from '../config/logger'
import { chromium } from 'playwright'

export class LiderScraper extends BaseScraper {
  chainSlug = 'lider'

  async scrapeProducts(url: string): Promise<ScrapedProduct[]> {
    const browser = await chromium.launch({
      headless: process.env.SCRAPER_HEADLESS !== 'false',
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    })

    const products: ScrapedProduct[] = []

    try {
      const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        viewport: { width: 1280, height: 900 },
      })
      const page = await context.newPage()

      // Lider (Walmart Chile) uses GraphQL API — we can intercept it
      const apiProducts: ScrapedProduct[] = []
      page.on('response', async response => {
        if (response.url().includes('/api/graphql') && response.request().method() === 'POST') {
          try {
            const json = await response.json()
            const edges = json?.data?.productSearch?.products ?? []
            for (const item of edges) {
              const name = item.productName
              const price = item.priceRange?.sellingPrice?.lowPrice
              const originalPrice = item.priceRange?.listPrice?.lowPrice
              const image = item.items?.[0]?.images?.[0]?.imageUrl
              const brand = item.brand

              if (name && price) {
                apiProducts.push({
                  name,
                  price: Number(price),
                  original_price: originalPrice ? Number(originalPrice) : undefined,
                  image_url: image ?? null,
                  brand: brand ?? null,
                  in_stock: true,
                })
              }
            }
          } catch {
            // Not all responses are JSON — ignore
          }
        }
      })

      const categories = [
        '/lacteos-quesos-y-huevos',
        '/despensa',
        '/frutas-y-verduras',
        '/carnes-y-mariscos',
        '/bebestibles',
        '/limpieza',
        '/higiene-y-cuidado-personal',
      ]

      for (const category of categories) {
        let pageNum = 0

        for (let attempt = 0; attempt < 15; attempt++) {
          const pageUrl = `${url}${category}?page=${pageNum}&count=50`
          logger.debug(`[lider] Scraping: ${pageUrl}`)

          const prevCount = apiProducts.length

          try {
            await page.goto(pageUrl, { waitUntil: 'networkidle', timeout: Number(process.env.SCRAPER_TIMEOUT_MS) || 30000 })
            await this.randomDelay(1500, 2500)
          } catch (err) {
            logger.warn(`[lider] Navigation error: ${err}`)
          }

          // If no new products were intercepted, stop paginating this category
          if (apiProducts.length === prevCount && attempt > 0) break
          pageNum++
        }

        products.push(...apiProducts.splice(0))
        await this.randomDelay(2000, 4000)
      }

      await context.close()
    } finally {
      await browser.close()
    }

    logger.info(`[lider] Total scraped: ${products.length} products from ${url}`)
    return products
  }
}
