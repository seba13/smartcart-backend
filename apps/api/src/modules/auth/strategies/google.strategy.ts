import { Strategy as GoogleStrategy } from 'passport-google-oauth20'
import { db } from '../../../config/database'
import { QueryTypes } from 'sequelize'
import { User } from '../../../types'

export const googleStrategy = new GoogleStrategy(
  {
    clientID: process.env.GOOGLE_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    callbackURL: process.env.GOOGLE_CALLBACK_URL!,
  },
  async (_accessToken, _refreshToken, profile, done) => {
    try {
      const email = profile.emails?.[0]?.value?.toLowerCase()
      const googleId = profile.id
      const name = profile.displayName
      const avatarUrl = profile.photos?.[0]?.value ?? null

      if (!email) return done(new Error('No email from Google profile'))

      // Check if user exists by google_id or email
      let [user] = await db.query<User>(
        'SELECT id, email, name, zone_id, google_id, avatar_url, auth_provider FROM users WHERE google_id = ? OR email = ? LIMIT 1',
        { replacements: [googleId, email], type: QueryTypes.SELECT }
      )

      if (user) {
        // Update google fields if needed
        await db.query(
          `UPDATE users
           SET google_id = ?, avatar_url = ?,
               auth_provider = IF(auth_provider = 'local', 'both', auth_provider)
           WHERE id = ?`,
          { replacements: [googleId, avatarUrl, user.id], type: QueryTypes.UPDATE }
        )
        user = { ...user, google_id: googleId, avatar_url: avatarUrl }
      } else {
        // Create new user
        const [result] = await db.query(
          `INSERT INTO users (email, name, google_id, avatar_url, auth_provider)
           VALUES (?, ?, ?, ?, 'google')`,
          { replacements: [email, name, googleId, avatarUrl], type: QueryTypes.INSERT }
        ) as any

        const insertId = result as number
        ;[user] = await db.query<User>(
          'SELECT id, email, name, zone_id, google_id, avatar_url, auth_provider FROM users WHERE id = ?',
          { replacements: [insertId], type: QueryTypes.SELECT }
        )

        // Create initial token balance
        const resetAt = new Date()
        resetAt.setMonth(resetAt.getMonth() + 1)
        await db.query(
          'INSERT INTO token_balances (user_id, balance, monthly_allowance, reset_at) VALUES (?, ?, ?, ?)',
          {
            replacements: [insertId, Number(process.env.FREE_MONTHLY_TOKENS) || 50,
              Number(process.env.FREE_MONTHLY_TOKENS) || 50, resetAt],
            type: QueryTypes.INSERT,
          }
        )
      }

      return done(null, user)
    } catch (err) {
      return done(err as Error)
    }
  }
)
