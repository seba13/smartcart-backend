import { QueryTypes } from 'sequelize'
import { db } from '../../config/database'
import { Product } from '../../types'

export interface ProductSearchOptions {
  q?: string
  zone_id?: number
  category?: string
  page?: number
  limit?: number
}

export class ProductsService {
  static async search(opts: ProductSearchOptions) {
    const { q, zone_id, category, page = 1, limit = 20 } = opts
    const offset = (page - 1) * limit

    const whereConditions: string[] = []
    const replacements: Record<string, any> = { limit, offset }

    if (q) {
      whereConditions.push(`(p.name LIKE :q OR p.brand LIKE :q OR p.category LIKE :q)`)
      replacements.q = `%${q}%`
    }
    if (category) {
      whereConditions.push('p.category = :category')
      replacements.category = category
    }

    const where = whereConditions.length ? `WHERE ${whereConditions.join(' AND ')}` : ''

    // If zone provided, attach best price for that zone
    if (zone_id) {
      replacements.zone_id = zone_id
      const rows = await db.query(
        `SELECT p.id, p.name, p.slug, p.category, p.brand, p.unit, p.unit_size, p.image_url,
                MIN(lp.price) AS min_price, MAX(lp.price) AS max_price,
                COUNT(DISTINCT lp.store_id) AS store_count
         FROM products p
         LEFT JOIN latest_prices lp ON lp.product_id = p.id
         LEFT JOIN stores s ON s.id = lp.store_id AND s.zone_id = :zone_id
         ${where}
         GROUP BY p.id
         ORDER BY p.name ASC
         LIMIT :limit OFFSET :offset`,
        { replacements, type: QueryTypes.SELECT }
      )

      const [[{ total }]] = await db.query(
        `SELECT COUNT(*) AS total FROM products p ${where}`,
        { replacements, type: QueryTypes.SELECT }
      ) as any

      return { products: rows, total: Number(total), page, limit }
    }

    const rows = await db.query<Product>(
      `SELECT id, name, slug, category, brand, unit, unit_size, image_url
       FROM products p ${where}
       ORDER BY name ASC LIMIT :limit OFFSET :offset`,
      { replacements, type: QueryTypes.SELECT }
    )

    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total FROM products p ${where}`,
      { replacements, type: QueryTypes.SELECT }
    ) as any

    return { products: rows, total: Number(total), page, limit }
  }

  static async findById(id: number, zone_id?: number) {
    const [product] = await db.query<Product>(
      'SELECT * FROM products WHERE id = ?',
      { replacements: [id], type: QueryTypes.SELECT }
    )
    if (!product) return null

    if (zone_id) {
      const prices = await db.query(
        `SELECT lp.price, lp.original_price, lp.in_stock, lp.scraped_at,
                s.id AS store_id, s.name AS store_name, s.address,
                sc.name AS chain_name, sc.slug AS chain_slug, sc.logo_url
         FROM latest_prices lp
         JOIN stores s ON s.id = lp.store_id
         JOIN store_chains sc ON sc.id = s.chain_id
         WHERE lp.product_id = :product_id
           AND (s.zone_id = :zone_id OR sc.single_price_source = TRUE)
         ORDER BY lp.price ASC`,
        { replacements: { product_id: id, zone_id }, type: QueryTypes.SELECT }
      )
      return { ...product, prices }
    }

    return product
  }

  static async getCategories(): Promise<string[]> {
    const rows = await db.query<{ category: string }>(
      'SELECT DISTINCT category FROM products WHERE category IS NOT NULL ORDER BY category ASC',
      { type: QueryTypes.SELECT }
    )
    return rows.map(r => r.category)
  }
}
