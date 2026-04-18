export interface User {
  id: number
  email: string
  name: string | null
  zone_id: number | null
  google_id: string | null
  avatar_url: string | null
  auth_provider: 'local' | 'google' | 'both'
  created_at: Date
}

// Augment Express Request so req.user is typed
declare global {
  namespace Express {
    interface User {
      id: number
      email: string
      name: string | null
      zone_id: number | null
      google_id: string | null
      avatar_url: string | null
      auth_provider: 'local' | 'google' | 'both'
      created_at: Date
    }
  }
}

export interface Zone {
  id: number
  name: string
  region: string | null
  country: string
  lat: number | null
  lng: number | null
}

export interface StoreChain {
  id: number
  name: string
  slug: string
  base_url: string | null
  logo_url: string | null
  active: boolean
  single_price_source: boolean
  master_scrape_url: string | null
}

export interface Store {
  id: number
  chain_id: number
  zone_id: number
  name: string | null
  address: string | null
  lat: number | null
  lng: number | null
  scrape_url: string | null
  last_scraped_at: Date | null
  active: boolean
}

export interface Product {
  id: number
  name: string
  slug: string
  category: string | null
  brand: string | null
  unit: string | null
  unit_size: number | null
  image_url: string | null
}

export interface Price {
  id: number
  product_id: number
  store_id: number
  price: number
  original_price: number | null
  in_stock: boolean
  scraped_at: Date
}

export interface CartItem {
  product_id: number
  store_id: number
  quantity: number
  unit_price: number
  substituted?: boolean
  added_by?: 'user' | 'ai'
}

export interface OptimizeRequest {
  zone_id: number
  budget: number
  optimization_mode: 'single_store' | 'multi_store'
  items: Array<{
    product_id: number
    quantity: number
    priority?: 1 | 2 | 3
  }>
}

export interface OptimizeResult {
  cart_items: CartItem[]
  total_price: number
  missing_items: number[]
  savings_vs_best_single?: number
}

export interface ScrapedProduct {
  name: string
  sku?: string
  price: number
  original_price?: number
  in_stock: boolean
  image_url?: string
  category?: string
  brand?: string
  unit?: string
  unit_size?: number
}

export interface JwtPayload {
  sub: number
  email: string
  iat?: number
  exp?: number
}
