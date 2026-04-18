import { QueryTypes } from 'sequelize'
import { db } from '../../config/database'
import { OptimizeRequest, OptimizeResult, CartItem } from '../../types'
import { haversine } from '../../utils/helpers'

interface PriceRow {
  product_id: number
  store_id: number
  price: number
  original_price: number | null
  in_stock: boolean
  chain_id: number
  single_price_source: boolean
  chain_slug: string
  store_lat: number | null
  store_lng: number | null
}

interface ZoneRow {
  lat: number | null
  lng: number | null
}

export class CartOptimizerService {
  static async optimize(req: OptimizeRequest): Promise<OptimizeResult> {
    const { zone_id, budget, optimization_mode, items } = req

    // Fetch zone coordinates for nearest-store logic
    const [zone] = await db.query<ZoneRow>(
      'SELECT lat, lng FROM zones WHERE id = ?',
      { replacements: [zone_id], type: QueryTypes.SELECT }
    )

    const productIds = items.map(i => i.product_id)

    // Fetch latest prices for all requested products in this zone
    // (includes single_price_source chains globally)
    const prices = await db.query<PriceRow>(
      `SELECT lp.product_id, lp.store_id, lp.price, lp.original_price, lp.in_stock,
              sc.id AS chain_id, sc.single_price_source, sc.slug AS chain_slug,
              s.lat AS store_lat, s.lng AS store_lng
       FROM latest_prices lp
       JOIN stores s ON s.id = lp.store_id
       JOIN store_chains sc ON sc.id = s.chain_id
       WHERE lp.product_id IN (:productIds)
         AND lp.in_stock = TRUE
         AND (s.zone_id = :zone_id OR sc.single_price_source = TRUE)`,
      { replacements: { productIds, zone_id }, type: QueryTypes.SELECT }
    )

    if (optimization_mode === 'multi_store') {
      return this.optimizeMultiStore(items, prices, budget, zone)
    }
    return this.optimizeSingleStore(items, prices, budget, zone)
  }

  // ── Single store: find the store that minimizes total across all items ──────
  private static optimizeSingleStore(
    items: OptimizeRequest['items'],
    prices: PriceRow[],
    budget: number,
    zone: ZoneRow | undefined
  ): OptimizeResult {
    // Group prices by store_id
    const byStore = new Map<number, Map<number, PriceRow>>()
    for (const p of prices) {
      if (!byStore.has(p.store_id)) byStore.set(p.store_id, new Map())
      byStore.get(p.store_id)!.set(p.product_id, p)
    }

    let bestStore: number | null = null
    let bestTotal = Infinity
    let bestCoverage = 0

    for (const [storeId, storePrices] of byStore) {
      let total = 0
      let coverage = 0
      for (const item of items) {
        const p = storePrices.get(item.product_id)
        if (p) {
          total += p.price * item.quantity
          coverage++
        }
      }
      // Prefer stores with more coverage, then lower total
      if (coverage > bestCoverage || (coverage === bestCoverage && total < bestTotal)) {
        bestStore = storeId
        bestTotal = total
        bestCoverage = coverage
      }
    }

    if (!bestStore) {
      return { cart_items: [], total_price: 0, missing_items: items.map(i => i.product_id) }
    }

    const storePrices = byStore.get(bestStore)!
    return this.buildCartWithBudget(items, storePrices, budget, bestStore)
  }

  // ── Multi store: cheapest price per item across all stores ────────────────
  private static optimizeMultiStore(
    items: OptimizeRequest['items'],
    prices: PriceRow[],
    budget: number,
    zone: ZoneRow | undefined
  ): OptimizeResult {
    // Best price per product
    const bestByProduct = new Map<number, PriceRow>()
    for (const p of prices) {
      const current = bestByProduct.get(p.product_id)
      if (!current || p.price < current.price) {
        bestByProduct.set(p.product_id, p)
      }
    }

    const cartItems: CartItem[] = []
    const missing: number[] = []
    let total = 0

    // Sort by priority then price ascending to fit in budget
    const sorted = [...items].sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2))

    for (const item of sorted) {
      const best = bestByProduct.get(item.product_id)
      if (!best) {
        missing.push(item.product_id)
        continue
      }
      const itemTotal = best.price * item.quantity
      if (total + itemTotal <= budget) {
        cartItems.push({
          product_id: item.product_id,
          store_id: best.store_id,
          quantity: item.quantity,
          unit_price: best.price,
          added_by: 'ai',
        })
        total += itemTotal
      } else {
        missing.push(item.product_id)
      }
    }

    // Calculate savings vs best single store
    const singleResult = this.optimizeSingleStore(items, prices, Infinity, zone)
    const savings = Math.max(0, singleResult.total_price - total)

    return { cart_items: cartItems, total_price: total, missing_items: missing, savings_vs_best_single: savings }
  }

  private static buildCartWithBudget(
    items: OptimizeRequest['items'],
    storePrices: Map<number, PriceRow>,
    budget: number,
    storeId: number
  ): OptimizeResult {
    const cartItems: CartItem[] = []
    const missing: number[] = []
    let total = 0

    const sorted = [...items].sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2))

    for (const item of sorted) {
      const p = storePrices.get(item.product_id)
      if (!p) { missing.push(item.product_id); continue }
      const itemTotal = p.price * item.quantity
      if (total + itemTotal <= budget) {
        cartItems.push({
          product_id: item.product_id,
          store_id: storeId,
          quantity: item.quantity,
          unit_price: p.price,
          added_by: 'ai',
        })
        total += itemTotal
      } else {
        missing.push(item.product_id)
      }
    }

    return { cart_items: cartItems, total_price: total, missing_items: missing }
  }

  // Find nearest store for a single_price_source chain
  static async getNearestStore(chainId: number, zoneLat: number, zoneLng: number) {
    const stores = await db.query<{ id: number; name: string; address: string; lat: number; lng: number }>(
      'SELECT id, name, address, lat, lng FROM stores WHERE chain_id = ? AND active = TRUE AND lat IS NOT NULL',
      { replacements: [chainId], type: QueryTypes.SELECT }
    )
    if (!stores.length) return null
    return stores.reduce((nearest, store) => {
      const d = haversine(zoneLat, zoneLng, store.lat, store.lng)
      const dn = haversine(zoneLat, zoneLng, nearest.lat, nearest.lng)
      return d < dn ? store : nearest
    })
  }
}
