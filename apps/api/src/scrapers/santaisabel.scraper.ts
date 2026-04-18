import { BaseScraper } from './base.scraper'
import { ScrapedProduct } from '../types'
import { logger } from '../config/logger'
import chromium from 'puppeteer'

export class SantaIsabelScraper extends BaseScraper {
  chainSlug = 'santaisabel'

  async scrapeProducts(url: string): Promise<ScrapedProduct[]> {
    const browser = await chromium.launch({
      headless: process.env.SCRAPER_HEADLESS !== 'false',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
    })

    const products: ScrapedProduct[] = []

    try {
      const page = await browser.newPage()
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      )
      await page.setViewport({ width: 1280, height: 800 })

      const categories = [
        '/lacteos-huevos-y-frios',
        '/despensa',
        '/frutas-y-verduras',
        '/carnes-y-pescados',
        '/bebestibles',
        '/limpieza',
        '/cuidado-personal',
      ]

      for (const category of categories) {
        let pageNum = 1
        let hasMore = true

        while (hasMore) {
          const pageUrl = `${url}${category}?page=${pageNum}`
          logger.debug(`[santaisabel] Scraping: ${pageUrl}`)

          try {
            await page.goto(pageUrl, {
              waitUntil: 'networkidle2',
              timeout: Number(process.env.SCRAPER_TIMEOUT_MS) || 30000,
            })

            await page.waitForSelector('[class*="product-card"], [class*="ProductCard"], .shelf-item', {
              timeout: 10000,
            }).catch(() => null)

            const pageProducts = await page.evaluate(() => {
              const items: any[] = []
              // Selectors adapted for Santa Isabel's DOM structure
              const cards = document.querySelectorAll(
                '[class*="product-card"], [class*="ProductCard"], .shelf-item, [data-testid="product-card"]'
              )

              cards.forEach(card => {
                const nameEl = card.querySelector('[class*="product-name"], [class*="ProductName"], .shelf-item__title, h3')
                const priceEl = card.querySelector('[class*="price-best"], [class*="PriceBest"], .shelf-price__best, [class*="selling-price"]')
                const origPriceEl = card.querySelector('[class*="price-old"], [class*="PriceOld"], .shelf-price__list, [class*="list-price"]')
                const imgEl = card.querySelector('img')
                const categoryEl = card.closest('[data-category]')

                const name = nameEl?.textContent?.trim()
                const priceText = priceEl?.textContent?.replace(/[^0-9]/g, '')
                const origPriceText = origPriceEl?.textContent?.replace(/[^0-9]/g, '')

                if (name && priceText) {
                  items.push({
                    name,
                    price: Number(priceText),
                    original_price: origPriceText ? Number(origPriceText) : null,
                    image_url: imgEl?.src ?? null,
                    category: categoryEl?.getAttribute('data-category') ?? null,
                    in_stock: !card.querySelector('[class*="out-of-stock"], [class*="OutOfStock"]'),
                  })
                }
              })
              return items
            })

            if (pageProducts.length === 0) {
              hasMore = false
            } else {
              products.push(...pageProducts.map(p => ({
                name: p.name,
                price: p.price,
                original_price: p.original_price,
                image_url: p.image_url,
                category: category.replace('/', ''),
                in_stock: p.in_stock,
              })))
              pageNum++
              await this.randomDelay(1500, 3000)
            }
          } catch (err) {
            logger.warn(`[santaisabel] Failed page ${pageUrl}:`, err)
            hasMore = false
          }
        }
      }
    } finally {
      await browser.close()
    }

    logger.info(`[santaisabel] Total scraped: ${products.length} products`)
    return products
  }
}
