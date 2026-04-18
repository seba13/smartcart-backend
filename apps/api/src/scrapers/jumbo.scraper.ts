import { BaseScraper } from './base.scraper'
import { ScrapedProduct } from '../types'
import { logger } from '../config/logger'
import { chromium } from 'playwright'

export class JumboScraper extends BaseScraper {
  chainSlug = 'jumbo'

  async scrapeProducts(url: string): Promise<ScrapedProduct[]> {
    const browser = await chromium.launch({
      headless: process.env.SCRAPER_HEADLESS !== 'false',
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    })

    const products: ScrapedProduct[] = []

    try {
      const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        viewport: { width: 1280, height: 800 },
      })
      const page = await context.newPage()

      // Jumbo uses query params for store selection
      const storeUrl = url.includes('?') ? url : `${url}?sc=5` // default store code

      const categories = [
        '/lacteos',
        '/despensa',
        '/frutas-verduras',
        '/carnes',
        '/bebidas',
        '/limpieza-del-hogar',
        '/cuidado-personal',
      ]

      for (const category of categories) {
        let pageNum = 1
        let hasMore = true

        while (hasMore && pageNum <= 20) { // safety cap
          const pageUrl = `${storeUrl}${category}?page=${pageNum}`
          logger.debug(`[jumbo] Scraping: ${pageUrl}`)

          try {
            await page.goto(pageUrl, { waitUntil: 'networkidle', timeout: Number(process.env.SCRAPER_TIMEOUT_MS) || 30000 })

            // Wait for product grid
            await page.waitForSelector('.product-summary-2, [class*="ProductCard"], .vtex-product-summary', {
              timeout: 10000,
            }).catch(() => null)

            const pageProducts = await page.evaluate(() => {
              const items: any[] = []
              const cards = document.querySelectorAll(
                '.product-summary-2, [class*="productSummary"], [class*="ProductCard"], .vtex-product-summary-2'
              )

              cards.forEach(card => {
                const nameEl = card.querySelector('.vtex-product-summary-2-app__title, [class*="productName"], h3, h2')
                const sellingPriceEl = card.querySelector('[class*="sellingPrice"], [class*="selling-price"], .price__selling-price')
                const listPriceEl = card.querySelector('[class*="listPrice"], [class*="list-price"], .price__list-price')
                const imgEl = card.querySelector('img.vtex-product-summary-2, img[class*="product"], img')
                const brandEl = card.querySelector('[class*="brand"], .vtex-product-summary-2-app__brand')

                const name = nameEl?.textContent?.trim()
                const sellingPriceText = sellingPriceEl?.textContent?.replace(/[^0-9]/g, '')
                const listPriceText = listPriceEl?.textContent?.replace(/[^0-9]/g, '')

                if (name && sellingPriceText) {
                  items.push({
                    name,
                    price: Number(sellingPriceText),
                    original_price: listPriceText ? Number(listPriceText) : null,
                    image_url: imgEl?.getAttribute('src') ?? null,
                    brand: brandEl?.textContent?.trim() ?? null,
                    in_stock: !card.querySelector('[class*="unavailable"], [class*="outOfStock"]'),
                  })
                }
              })
              return items
            })

            if (pageProducts.length === 0) {
              hasMore = false
            } else {
              products.push(...pageProducts.map(p => ({
                ...p,
                category: category.replace('/', ''),
              })))
              pageNum++
              await this.randomDelay(1000, 2500)
            }
          } catch (err) {
            logger.warn(`[jumbo] Failed page ${pageUrl}:`, err)
            hasMore = false
          }
        }
      }

      await context.close()
    } finally {
      await browser.close()
    }

    logger.info(`[jumbo] Total scraped: ${products.length} products from ${url}`)
    return products
  }
}
