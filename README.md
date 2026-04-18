# SmartCart 🛒

Aplicación web que compara precios de supermercados chilenos en tiempo real y genera un carrito optimizado al menor precio total, con un **chat IA** que recibe presupuesto + lista de productos y devuelve el mejor carrito posible.

---

## Stack

| Capa | Tecnología |
|---|---|
| Backend | Node.js 20 + Express 5 + TypeScript |
| Base de datos | MySQL 8 + Sequelize |
| Cache / Colas | Redis 7 + BullMQ |
| Scraping | Puppeteer + Playwright |
| Chat tiempo real | Socket.io |
| IA | Anthropic Claude API |
| Auth | Passport.js (JWT + Google OAuth 2.0) |
| Pagos | Stripe Checkout + Webhooks |
| Infra | Docker Compose + Nginx |

---

## Inicio rápido

### 1. Clonar y configurar entorno

```bash
git clone https://github.com/tu-usuario/smartcart.git
cd smartcart
cp .env.example .env
# Edita .env con tus keys reales
```

### 2. Levantar infraestructura

```bash
docker compose up -d
```

Esto levanta MySQL 8 (puerto 3306), Redis 7 (puerto 6379) y la API (puerto 3001).

El schema SQL se ejecuta automáticamente al iniciar MySQL gracias a `init.sql`.

### 3. Desarrollo local (sin Docker para la API)

```bash
docker compose up -d mysql redis

cd apps/api
npm install
npm run dev
```

La API quedará en `http://localhost:3001`.

---

## Comandos útiles

```bash
# Scraping manual
npm run scrape -- --chain=jumbo --zone=1
npm run scrape -- --chain=santaisabel
npm run scrape                          # todas las cadenas

# Tests
npm test
npm test -- --coverage

# Build producción
npm run build
```

---

## Endpoints principales

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/register` | Registro email/password |
| POST | `/api/auth/login` | Login |
| GET | `/api/auth/google` | OAuth Google |
| GET | `/api/products/search` | Buscar productos con precios |
| GET | `/api/zones/nearest` | Zona más cercana (por GPS) |
| GET | `/api/stores/nearby` | Sucursales cercanas |
| POST | `/api/carts/optimize` | Optimizar carrito |
| POST | `/api/chat/message` | Enviar mensaje al chat IA |
| GET | `/api/subscriptions/plans` | Planes disponibles |
| POST | `/api/subscriptions/checkout` | Iniciar pago Stripe |

---

## Estructura del proyecto

```
smartcart/
├── apps/api/src/
│   ├── config/         # DB, Redis, Socket.io, Passport, Logger
│   ├── middlewares/    # Auth, ErrorHandler, RateLimiter
│   ├── modules/
│   │   ├── auth/       # JWT + Google OAuth
│   │   ├── users/      # Perfil
│   │   ├── products/   # Catálogo + precios
│   │   ├── stores/     # Zonas + sucursales
│   │   ├── cart/       # CRUD + optimizador
│   │   ├── chat/       # Claude API + streaming
│   │   ├── tokens/     # Saldo de tokens
│   │   ├── subscriptions/ # Stripe
│   │   └── scraper/    # Admin routes
│   ├── scrapers/       # JumboScraper, LiderScraper, SantaIsabelScraper
│   ├── queues/         # BullMQ workers + cron
│   ├── utils/          # AppError, fuzzyMatch, haversine, slugify
│   └── app.ts          # Entrada principal
├── docker-compose.yml
├── docker-compose.prod.yml
└── nginx.conf
```

---

## Arquitectura del scraper

- **`single_price_source = TRUE`** (Santa Isabel): un solo scrape desde la URL maestra, precio único nacional. Sucursal sugerida = la más cercana al usuario (Haversine).
- **`single_price_source = FALSE`** (Jumbo, Lider): scrape por sucursal, concurrencia controlada con `p-limit`.

Los jobs corren automáticamente via BullMQ según el cron `SCRAPE_CRON` (default: `0 6 * * *`).

---

## Producción

```bash
docker compose -f docker-compose.prod.yml up -d
```

Requiere certificados SSL en `./ssl/fullchain.pem` y `./ssl/privkey.pem` (Let's Encrypt recomendado).

---

## Licencia

MIT
