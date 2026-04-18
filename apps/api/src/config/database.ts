import { Sequelize } from 'sequelize'
import { logger } from './logger'

export const db = new Sequelize({
  dialect: 'mysql',
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  database: process.env.DB_NAME || 'smartcart',
  username: process.env.DB_USER || 'smartcart_user',
  password: process.env.DB_PASSWORD || 'changeme',
  logging: process.env.NODE_ENV === 'development'
    ? (msg) => logger.debug(msg)
    : false,
  pool: {
    max: 10,
    min: 0,
    acquire: 30000,
    idle: 10000,
  },
  define: {
    underscored: true,
    timestamps: true,
  },
})

export async function connectDB(): Promise<void> {
  try {
    await db.authenticate()
    logger.info('MySQL connection established')
  } catch (error) {
    logger.error('MySQL connection failed:', error)
    process.exit(1)
  }
}
