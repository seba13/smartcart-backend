import Stripe from 'stripe'
import { QueryTypes } from 'sequelize'
import { db } from '../../config/database'
import { AppError } from '../../utils/AppError'
import { logger } from '../../config/logger'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2024-04-10' })

const PLAN_PRICE_IDS: Record<string, string> = {
  basic: process.env.STRIPE_PRICE_BASIC!,
  pro: process.env.STRIPE_PRICE_PRO!,
}

const TOKEN_ALLOWANCES: Record<string, number> = {
  free: 50,
  basic: 500,
  pro: 2147483647,
}

export class SubscriptionsService {
  static async getPlans() {
    return db.query(
      'SELECT id, name, display_name, price_clp, tokens_per_month, max_carts, features FROM subscription_plans WHERE active = TRUE ORDER BY price_clp ASC',
      { type: QueryTypes.SELECT }
    )
  }

  static async getCurrentSubscription(userId: number) {
    const [sub] = await db.query(
      `SELECT us.*, sp.name AS plan_name, sp.display_name, sp.price_clp,
              sp.tokens_per_month, sp.max_carts, sp.features
       FROM user_subscriptions us
       JOIN subscription_plans sp ON sp.id = us.plan_id
       WHERE us.user_id = ? AND us.status IN ('active','trialing')
       ORDER BY us.created_at DESC LIMIT 1`,
      { replacements: [userId], type: QueryTypes.SELECT }
    )
    return sub ?? null
  }

  static async createCheckoutSession(userId: number, planName: 'basic' | 'pro'): Promise<string> {
    const priceId = PLAN_PRICE_IDS[planName]
    if (!priceId) throw new AppError(`Invalid plan: ${planName}`, 400, 'INVALID_PLAN')

    const [user] = await db.query<{ email: string }>(
      'SELECT email FROM users WHERE id = ?',
      { replacements: [userId], type: QueryTypes.SELECT }
    )

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      customer_email: user.email,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${process.env.FRONTEND_URL}/profile?checkout=success`,
      cancel_url: `${process.env.FRONTEND_URL}/pricing?checkout=cancel`,
      metadata: { user_id: String(userId), plan: planName },
      subscription_data: {
        metadata: { user_id: String(userId), plan: planName },
      },
    })

    return session.url!
  }

  static async cancelSubscription(userId: number): Promise<void> {
    const [sub] = await db.query<{ stripe_subscription_id: string }>(
      "SELECT stripe_subscription_id FROM user_subscriptions WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1",
      { replacements: [userId], type: QueryTypes.SELECT }
    )
    if (!sub?.stripe_subscription_id) throw new AppError('No active subscription', 404, 'NO_SUBSCRIPTION')

    await stripe.subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: true })
    await db.query(
      'UPDATE user_subscriptions SET cancel_at_period_end = TRUE WHERE stripe_subscription_id = ?',
      { replacements: [sub.stripe_subscription_id], type: QueryTypes.UPDATE }
    )
  }

  static async handleWebhook(rawBody: Buffer, signature: string): Promise<void> {
    let event: Stripe.Event

    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET!)
    } catch (err) {
      throw new AppError('Invalid webhook signature', 400, 'INVALID_SIGNATURE')
    }

    logger.info(`[stripe-webhook] Event: ${event.type}`)

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session
        await this.handleCheckoutCompleted(session)
        break
      }
      case 'customer.subscription.updated': {
        const sub = event.data.object as Stripe.Subscription
        await this.handleSubscriptionUpdated(sub)
        break
      }
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription
        await this.handleSubscriptionDeleted(sub)
        break
      }
      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice
        await this.handlePaymentFailed(invoice)
        break
      }
    }
  }

  private static async handleCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
    const userId = Number(session.metadata?.user_id)
    const planName = session.metadata?.plan as string

    if (!userId || !planName) return

    const [plan] = await db.query<{ id: number }>(
      'SELECT id FROM subscription_plans WHERE name = ?',
      { replacements: [planName], type: QueryTypes.SELECT }
    )
    if (!plan) return

    const stripeSub = await stripe.subscriptions.retrieve(session.subscription as string)

    // Deactivate any current active subscriptions
    await db.query(
      "UPDATE user_subscriptions SET status = 'cancelled' WHERE user_id = ? AND status = 'active'",
      { replacements: [userId], type: QueryTypes.UPDATE }
    )

    await db.query(
      `INSERT INTO user_subscriptions
         (user_id, plan_id, status, stripe_subscription_id, stripe_customer_id,
          current_period_start, current_period_end)
       VALUES (?, ?, 'active', ?, ?, FROM_UNIXTIME(?), FROM_UNIXTIME(?))`,
      {
        replacements: [
          userId, plan.id,
          stripeSub.id,
          typeof stripeSub.customer === 'string' ? stripeSub.customer : stripeSub.customer?.id,
          stripeSub.current_period_start,
          stripeSub.current_period_end,
        ],
        type: QueryTypes.INSERT,
      }
    )

    // Update token allowance
    const allowance = TOKEN_ALLOWANCES[planName] ?? TOKEN_ALLOWANCES.free
    await db.query(
      'UPDATE token_balances SET monthly_allowance = ?, balance = GREATEST(balance, ?) WHERE user_id = ?',
      { replacements: [allowance, allowance, userId], type: QueryTypes.UPDATE }
    )

    logger.info(`[stripe-webhook] Subscription activated for user ${userId} (${planName})`)
  }

  private static async handleSubscriptionUpdated(sub: Stripe.Subscription): Promise<void> {
    const status = sub.cancel_at_period_end ? 'active' : sub.status
    await db.query(
      `UPDATE user_subscriptions
       SET status = ?, cancel_at_period_end = ?,
           current_period_start = FROM_UNIXTIME(?),
           current_period_end = FROM_UNIXTIME(?)
       WHERE stripe_subscription_id = ?`,
      {
        replacements: [
          status, sub.cancel_at_period_end,
          sub.current_period_start, sub.current_period_end,
          sub.id,
        ],
        type: QueryTypes.UPDATE,
      }
    )
  }

  private static async handleSubscriptionDeleted(sub: Stripe.Subscription): Promise<void> {
    await db.query(
      "UPDATE user_subscriptions SET status = 'cancelled', cancelled_at = NOW() WHERE stripe_subscription_id = ?",
      { replacements: [sub.id], type: QueryTypes.UPDATE }
    )

    // Revert token allowance to free
    const [us] = await db.query<{ user_id: number }>(
      'SELECT user_id FROM user_subscriptions WHERE stripe_subscription_id = ?',
      { replacements: [sub.id], type: QueryTypes.SELECT }
    )
    if (us) {
      await db.query(
        'UPDATE token_balances SET monthly_allowance = ? WHERE user_id = ?',
        { replacements: [TOKEN_ALLOWANCES.free, us.user_id], type: QueryTypes.UPDATE }
      )
    }
  }

  private static async handlePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
    const subId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id
    if (subId) {
      await db.query(
        "UPDATE user_subscriptions SET status = 'past_due' WHERE stripe_subscription_id = ?",
        { replacements: [subId], type: QueryTypes.UPDATE }
      )
    }
  }
}
