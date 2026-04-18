import bcrypt from 'bcrypt'

const SALT_ROUNDS = 12

export class PasswordHelper {
  static async hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, SALT_ROUNDS)
  }

  static async compare(plain: string, hashed: string): Promise<boolean> {
    return bcrypt.compare(plain, hashed)
  }
}
