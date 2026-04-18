import { QueryTypes } from 'sequelize'
import { db } from '../../config/database'
import { AppError } from '../../utils/AppError'
import { CartItem, OptimizeRequest } from '../../types'
import { CartOptimizerService } from './cart.optimizer'

const CART_LIMITS: Record<string, number> = {
  free: Number(process.env.CART_LIMIT_FREE) || 3,
  basic: Number(process.env.CART_LIMIT_BASIC) || 15,
  pro: Infinity,
}

export class CartService {
  static async getActivePlanName(userId: number): Promise<string> {
    const [sub] = await db.query<{ plan_name: string }>(
      `SELECT sp.name AS plan_name
       FROM user_subscriptions us
       JOIN subscription_plans sp ON sp.id = us.plan_id
       WHERE us.user_id = ? AND us.status = 'active'
       ORDER BY us.created_at DESC LIMIT 1`,
      { replacements: [userId], type: QueryTypes.SELECT }
    )
    return sub?.plan_name ?? 'free'
  }

  static async checkQuota(userId: number): Promise<void> {
    const plan = await this.getActivePlanName(userId)
    const limit = CART_LIMITS[plan] ?? CART_LIMITS.free
    if (limit === Infinity) return

    const [{ count }] = await db.query<{ count: number }>(
      'SELECT COUNT(*) AS count FROM saved_carts WHERE user_id = ? AND is_active = TRUE',
      { replacements: [userId], type: QueryTypes.SELECT }
    )
    if (Number(count) >= limit) {
      throw new AppError(`Cart limit reached (${limit} on ${plan} plan)`, 403, 'CART_LIMIT_REACHED')
    }
  }

  static async listCarts(userId: number) {
    return db.query(
      `SELECT sc.*, COUNT(sci.id) AS item_count
       FROM saved_carts sc
       LEFT JOIN saved_cart_items sci ON sci.cart_id = sc.id
       WHERE sc.user_id = ? AND sc.is_active = TRUE
       GROUP BY sc.id
       ORDER BY sc.updated_at DESC`,
      { replacements: [userId], type: QueryTypes.SELECT }
    )
  }

  static async getCart(id: number, userId: number) {
    const [cart] = await db.query(
      'SELECT * FROM saved_carts WHERE id = ? AND user_id = ?',
      { replacements: [id, userId], type: QueryTypes.SELECT }
    )
    if (!cart) throw new AppError('Cart not found', 404, 'NOT_FOUND')
    return cart
  }

  static async createCart(
    userId: number,
    data: { name?: string; budget?: number; optimization_mode?: string; source?: string; chat_session_id?: number }
  ) {
    await this.checkQuota(userId)
    const [result] = await db.query(
      `INSERT INTO saved_carts (user_id, name, budget, optimization_mode, source, chat_session_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      {
        replacements: [
          userId,
          data.name ?? 'Mi carrito',
          data.budget ?? null,
          data.optimization_mode ?? 'single_store',
          data.source ?? 'manual',
          data.chat_session_id ?? null,
        ],
        type: QueryTypes.INSERT,
      }
    ) as any

    return this.getCart(result as number, userId)
  }

  static async updateCart(id: number, userId: number, data: Partial<{ name: string; budget: number; is_active: boolean }>) {
    await this.getCart(id, userId) // ownership check
    const fields = Object.keys(data).map(k => `${k} = ?`).join(', ')
    await db.query(
      `UPDATE saved_carts SET ${fields} WHERE id = ?`,
      { replacements: [...Object.values(data), id], type: QueryTypes.UPDATE }
    )
    return this.getCart(id, userId)
  }

  static async deleteCart(id: number, userId: number) {
    await this.getCart(id, userId) // ownership check
    await db.query(
      'UPDATE saved_carts SET is_active = FALSE WHERE id = ?',
      { replacements: [id], type: QueryTypes.UPDATE }
    )
  }

  static async getCartItems(cartId: number, userId: number) {
    await this.getCart(cartId, userId)
    return db.query(
      `SELECT sci.*, p.name AS product_name, p.image_url, p.unit, p.unit_size,
              p.brand, p.category, s.name AS store_name, sc2.name AS chain_name,
              sc2.logo_url AS chain_logo
       FROM saved_cart_items sci
       JOIN products p ON p.id = sci.product_id
       JOIN stores s ON s.id = sci.store_id
       JOIN store_chains sc2 ON sc2.id = s.chain_id
       WHERE sci.cart_id = ?
       ORDER BY sc2.name, p.name`,
      { replacements: [cartId], type: QueryTypes.SELECT }
    )
  }

  static async addItem(cartId: number, userId: number, item: { product_id: number; quantity: number; store_id?: number }) {
    await this.getCart(cartId, userId)
    await db.query(
      `INSERT INTO saved_cart_items (cart_id, product_id, store_id, quantity, added_by)
       VALUES (?, ?, ?, ?, 'user')
       ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity)`,
      { replacements: [cartId, item.product_id, item.store_id ?? null, item.quantity], type: QueryTypes.INSERT }
    )
    await this.recalcTotal(cartId)
  }

  static async updateItem(cartId: number, userId: number, itemId: number, data: { quantity?: number; store_id?: number }) {
    await this.getCart(cartId, userId)
    const fields = Object.keys(data).map(k => `${k} = ?`).join(', ')
    await db.query(
      `UPDATE saved_cart_items SET ${fields} WHERE id = ? AND cart_id = ?`,
      { replacements: [...Object.values(data), itemId, cartId], type: QueryTypes.UPDATE }
    )
    await this.recalcTotal(cartId)
  }

  static async removeItem(cartId: number, userId: number, itemId: number) {
    await this.getCart(cartId, userId)
    await db.query(
      'DELETE FROM saved_cart_items WHERE id = ? AND cart_id = ?',
      { replacements: [itemId, cartId], type: QueryTypes.DELETE }
    )
    await this.recalcTotal(cartId)
  }

  static async optimizeCart(cartId: number, userId: number, req: OptimizeRequest) {
    await this.getCart(cartId, userId)
    const result = await CartOptimizerService.optimize(req)

    // Clear existing AI items and insert new ones
    await db.query(
      "DELETE FROM saved_cart_items WHERE cart_id = ? AND added_by = 'ai'",
      { replacements: [cartId], type: QueryTypes.DELETE }
    )

    for (const item of result.cart_items) {
      await db.query(
        `INSERT INTO saved_cart_items (cart_id, product_id, store_id, quantity, unit_price, added_by)
         VALUES (?, ?, ?, ?, ?, 'ai')`,
        { replacements: [cartId, item.product_id, item.store_id, item.quantity, item.unit_price], type: QueryTypes.INSERT }
      )
    }

    await db.query(
      'UPDATE saved_carts SET budget = ?, optimization_mode = ?, total_price = ? WHERE id = ?',
      { replacements: [req.budget, req.optimization_mode, result.total_price, cartId], type: QueryTypes.UPDATE }
    )

    return { ...result, cart_id: cartId }
  }

  static async getQuota(userId: number) {
    const plan = await this.getActivePlanName(userId)
    const limit = CART_LIMITS[plan] ?? CART_LIMITS.free
    const [{ count }] = await db.query<{ count: number }>(
      'SELECT COUNT(*) AS count FROM saved_carts WHERE user_id = ? AND is_active = TRUE',
      { replacements: [userId], type: QueryTypes.SELECT }
    )
    return { used: Number(count), limit: limit === Infinity ? null : limit, plan }
  }

  private static async recalcTotal(cartId: number) {
    await db.query(
      `UPDATE saved_carts
       SET total_price = (
         SELECT COALESCE(SUM(unit_price * quantity), 0)
         FROM saved_cart_items WHERE cart_id = ?
       )
       WHERE id = ?`,
      { replacements: [cartId, cartId], type: QueryTypes.UPDATE }
    )
  }
}
