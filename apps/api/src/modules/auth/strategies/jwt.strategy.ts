import { Strategy as JwtStrategy, ExtractJwt, StrategyOptions } from 'passport-jwt'
import { db } from '../../../config/database'
import { QueryTypes } from 'sequelize'
import { User } from '../../../types'

const opts: StrategyOptions = {
  jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
  secretOrKey: process.env.JWT_SECRET!,
}

export const jwtStrategy = new JwtStrategy(opts, async (payload, done) => {
  try {
    const [user] = await db.query<User>(
      'SELECT id, email, name, zone_id, google_id, avatar_url, auth_provider, created_at FROM users WHERE id = ?',
      { replacements: [payload.sub], type: QueryTypes.SELECT }
    )
    if (!user) return done(null, false)
    return done(null, user)
  } catch (err) {
    return done(err, false)
  }
})
