import { Strategy as LocalStrategy } from 'passport-local'
import { db } from '../../../config/database'
import { QueryTypes } from 'sequelize'
import { PasswordHelper } from '../helpers/password.helper'
import { User } from '../../../types'

export const localStrategy = new LocalStrategy(
  { usernameField: 'email', passwordField: 'password' },
  async (email, password, done) => {
    try {
      const [user] = await db.query<User & { password: string }>(
        'SELECT * FROM users WHERE email = ? LIMIT 1',
        { replacements: [email.toLowerCase()], type: QueryTypes.SELECT }
      )
      if (!user) return done(null, false, { message: 'Invalid credentials' })
      if (!user.password) return done(null, false, { message: 'Use Google sign-in' })

      const valid = await PasswordHelper.compare(password, user.password)
      if (!valid) return done(null, false, { message: 'Invalid credentials' })

      // Don't expose password hash
      const { password: _pw, ...safeUser } = user
      return done(null, safeUser as User)
    } catch (err) {
      return done(err)
    }
  }
)
