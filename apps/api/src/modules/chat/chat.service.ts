import { QueryTypes } from 'sequelize'
import { Server as SocketServer } from 'socket.io'
import { db } from '../../config/database'
import { CartOptimizerService } from '../cart/cart.optimizer'
import { CartService } from '../cart/cart.service'
import { TokensService } from '../tokens/tokens.service'
import { AppError } from '../../utils/AppError'
import { fuzzyMatch } from '../../utils/helpers'
import { getLLMProvider } from './llm'

// El proveedor se instancia una vez al arrancar.
// Para cambiar de Anthropic a Ollama solo cambiar LLM_PROVIDER en .env
const llm = getLLMProvider()

interface ParsedRequest {
  budget: number | null
  items: Array<{ name: string; quantity: number }>
  optimization_mode: 'single_store' | 'multi_store'
}

function buildSystemPrompt(context: {
  zone_name: string
  optimization_mode: string
  cart_json: string
  savings_vs_best_single?: number
  cart_id: number | null
  missing_json: string
  alternatives_json: string
}): string {
  return `Eres SmartCart, un asistente de compras inteligente en Chile.
Tu rol es ayudar al usuario a comprar sus productos al menor precio posible dentro de su presupuesto, basándote en precios reales de supermercados de su zona.

Cuando el usuario te indique productos y presupuesto:
1. Analiza qué productos entran dentro del presupuesto
2. Si no alcanzan todos, explica cuáles quedan fuera y por qué
3. Sugiere alternativas más económicas cuando existan
4. Sé directo, amable y usa pesos chilenos (CLP) con formato "$X.XXX"
5. No inventes precios. Solo usa los datos provistos en el contexto.
6. Informa al usuario que puede editar su carrito desde el enlace generado.
7. Si el modo es multi_store, explica qué productos se compran en cada tienda y cuánto se ahorra.
8. Para supermercados con precio único nacional (ej. Santa Isabel), indica la sucursal más cercana.

Contexto actual:
- Zona del usuario: ${context.zone_name}
- Modo de optimización: ${context.optimization_mode}
- Carrito optimizado: ${context.cart_json}
${context.savings_vs_best_single ? `- Ahorro vs mejor tienda única: $${context.savings_vs_best_single.toLocaleString('es-CL')}` : ''}
- ID del carrito generado: ${context.cart_id ?? 'pendiente'}
- Productos que no alcanzaron: ${context.missing_json}
- Alternativas disponibles: ${context.alternatives_json}

Responde siempre en español chileno, de manera amable y concisa.`
}

export class ChatService {
  static async createSession(userId: number): Promise<{ id: number }> {
    const [result] = await db.query(
      'INSERT INTO chat_sessions (user_id) VALUES (?)',
      { replacements: [userId], type: QueryTypes.INSERT }
    ) as any
    return { id: result as number }
  }

  static async listSessions(userId: number) {
    return db.query(
      `SELECT cs.id, cs.cart_id, cs.created_at,
              (SELECT content FROM chat_messages WHERE session_id = cs.id AND role = 'user' ORDER BY id ASC LIMIT 1)
                AS first_message
       FROM chat_sessions cs
       WHERE cs.user_id = ?
       ORDER BY cs.created_at DESC
       LIMIT 20`,
      { replacements: [userId], type: QueryTypes.SELECT }
    )
  }

  static async getSession(id: number, userId: number) {
    const [session] = await db.query(
      'SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?',
      { replacements: [id, userId], type: QueryTypes.SELECT }
    )
    if (!session) throw new AppError('Session not found', 404, 'NOT_FOUND')

    const messages = await db.query(
      'SELECT id, role, content, created_at FROM chat_messages WHERE session_id = ? ORDER BY id ASC',
      { replacements: [id], type: QueryTypes.SELECT }
    )
    return { session, messages }
  }

  static async parseUserIntent(message: string): Promise<ParsedRequest> {
    const systemPrompt = `Extrae del mensaje del usuario: presupuesto (número en CLP), lista de productos con cantidades, y modo de optimización (single_store o multi_store; default: single_store).
Responde SOLO en JSON válido, sin texto adicional, sin bloques de código markdown, con el formato exacto:
{"budget": number|null, "items": [{"name": string, "quantity": number}], "optimization_mode": "single_store"|"multi_store"}`

    const text = await llm.complete(systemPrompt, message)

    try {
      return JSON.parse(text.replace(/```json|```/g, '').trim())
    } catch {
      return { budget: null, items: [], optimization_mode: 'single_store' }
    }
  }

  static async resolveProducts(
    items: Array<{ name: string; quantity: number }>,
    _zoneId: number
  ): Promise<Array<{ product_id: number; quantity: number; name: string }>> {
    const products = await db.query<{ id: number; name: string }>(
      'SELECT id, name FROM products ORDER BY name ASC',
      { type: QueryTypes.SELECT }
    )

    const resolved: Array<{ product_id: number; quantity: number; name: string }> = []
    for (const item of items) {
      const match = products.find(p => fuzzyMatch(item.name, p.name))
      if (match) {
        resolved.push({ product_id: match.id, quantity: item.quantity, name: match.name })
      }
    }
    return resolved
  }

  static async processMessage(
    sessionId: number,
    userId: number,
    userMessage: string,
    io: SocketServer
  ): Promise<void> {
    const [session] = await db.query<{ user_id: number; cart_id: number | null }>(
      'SELECT user_id, cart_id FROM chat_sessions WHERE id = ?',
      { replacements: [sessionId], type: QueryTypes.SELECT }
    )
    if (!session || session.user_id !== userId) {
      throw new AppError('Session not found', 404, 'NOT_FOUND')
    }

    const [msgResult] = await db.query(
      "INSERT INTO chat_messages (session_id, role, content) VALUES (?, 'user', ?)",
      { replacements: [sessionId, userMessage], type: QueryTypes.INSERT }
    ) as any

    await TokensService.debit(userId, 1, msgResult as number)

    const [user] = await db.query<{ zone_id: number | null }>(
      'SELECT zone_id FROM users WHERE id = ?',
      { replacements: [userId], type: QueryTypes.SELECT }
    )
    const zoneId = user?.zone_id ?? 1

    const [zone] = await db.query<{ name: string }>(
      'SELECT name FROM zones WHERE id = ?',
      { replacements: [zoneId], type: QueryTypes.SELECT }
    )

    const parsed = await ChatService.parseUserIntent(userMessage)

    let cartId = session.cart_id
    let cartJson = '[]'
    let missingJson = '[]'
    const alternativesJson = '[]'
    let savingsVsBestSingle: number | undefined

    if (parsed.items.length > 0 && parsed.budget) {
      const resolved = await ChatService.resolveProducts(parsed.items, zoneId)

      if (resolved.length > 0) {
        const optimizeReq = {
          zone_id: zoneId,
          budget: parsed.budget,
          optimization_mode: parsed.optimization_mode,
          items: resolved.map(r => ({ product_id: r.product_id, quantity: r.quantity })),
        }

        const optimResult = await CartOptimizerService.optimize(optimizeReq)
        savingsVsBestSingle = optimResult.savings_vs_best_single

        if (!cartId) {
          const cart = await CartService.createCart(userId, {
            name: `Chat ${new Date().toLocaleDateString('es-CL')}`,
            budget: parsed.budget,
            optimization_mode: parsed.optimization_mode,
            source: 'chat',
            chat_session_id: sessionId,
          }) as any
          cartId = cart.id
          await db.query(
            'UPDATE chat_sessions SET cart_id = ? WHERE id = ?',
            { replacements: [cartId, sessionId], type: QueryTypes.UPDATE }
          )
        }

        await CartService.optimizeCart(cartId!, userId, optimizeReq)
        cartJson = JSON.stringify(optimResult.cart_items)
        missingJson = JSON.stringify(optimResult.missing_items)
      }
    }

    const history = await db.query<{ role: 'user' | 'assistant'; content: string }>(
      'SELECT role, content FROM chat_messages WHERE session_id = ? ORDER BY id ASC',
      { replacements: [sessionId], type: QueryTypes.SELECT }
    )

    const systemPrompt = buildSystemPrompt({
      zone_name: zone?.name ?? 'Chile',
      optimization_mode: parsed.optimization_mode,
      cart_json: cartJson,
      savings_vs_best_single: savingsVsBestSingle,
      cart_id: cartId,
      missing_json: missingJson,
      alternatives_json: alternativesJson,
    })

    const socketRoom = `session:${sessionId}`

    const { fullText, tokensUsed } = await llm.stream(
      systemPrompt,
      history,
      (chunk) => {
        io.to(socketRoom).emit('chat:chunk', { text: chunk, session_id: sessionId })
      }
    )

    const [assistantMsgResult] = await db.query(
      "INSERT INTO chat_messages (session_id, role, content) VALUES (?, 'assistant', ?)",
      { replacements: [sessionId, fullText], type: QueryTypes.INSERT }
    ) as any

    await TokensService.debit(
      userId,
      Math.ceil(tokensUsed / 1000),
      assistantMsgResult as number,
      tokensUsed
    )

    io.to(socketRoom).emit('chat:done', {
      session_id: sessionId,
      cart_id: cartId,
      message_id: assistantMsgResult,
    })
  }
}


// import Anthropic from '@anthropic-ai/sdk'
// import { QueryTypes } from 'sequelize'
// import { Server as SocketServer } from 'socket.io'
// import { db } from '../../config/database'
// import { CartOptimizerService } from '../cart/cart.optimizer'
// import { CartService } from '../cart/cart.service'
// import { TokensService } from '../tokens/tokens.service'
// import { AppError } from '../../utils/AppError'
// import { fuzzyMatch } from '../../utils/helpers'

// const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

// interface ParsedRequest {
//   budget: number | null
//   items: Array<{ name: string; quantity: number }>
//   optimization_mode: 'single_store' | 'multi_store'
// }

// function buildSystemPrompt(context: {
//   zone_name: string
//   optimization_mode: string
//   cart_json: string
//   savings_vs_best_single?: number
//   cart_id: number | null
//   missing_json: string
//   alternatives_json: string
// }): string {
//   return `Eres SmartCart, un asistente de compras inteligente en Chile.
// Tu rol es ayudar al usuario a comprar sus productos al menor precio posible dentro de su presupuesto, basándote en precios reales de supermercados de su zona.

// Cuando el usuario te indique productos y presupuesto:
// 1. Analiza qué productos entran dentro del presupuesto
// 2. Si no alcanzan todos, explica cuáles quedan fuera y por qué
// 3. Sugiere alternativas más económicas cuando existan
// 4. Sé directo, amable y usa pesos chilenos (CLP) con formato "$X.XXX"
// 5. No inventes precios. Solo usa los datos provistos en el contexto.
// 6. Informa al usuario que puede editar su carrito desde el enlace generado.
// 7. Si el modo es multi_store, explica qué productos se compran en cada tienda y cuánto se ahorra.
// 8. Para supermercados con precio único nacional (ej. Santa Isabel), indica la sucursal más cercana.

// Contexto actual:
// - Zona del usuario: ${context.zone_name}
// - Modo de optimización: ${context.optimization_mode}
// - Carrito optimizado: ${context.cart_json}
// ${context.savings_vs_best_single ? `- Ahorro vs mejor tienda única: $${context.savings_vs_best_single.toLocaleString('es-CL')}` : ''}
// - ID del carrito generado: ${context.cart_id ?? 'pendiente'}
// - Productos que no alcanzaron: ${context.missing_json}
// - Alternativas disponibles: ${context.alternatives_json}

// Responde siempre en español chileno, de manera amable y concisa.`
// }

// export class ChatService {
//   static async createSession(userId: number): Promise<{ id: number }> {
//     const [result] = await db.query(
//       'INSERT INTO chat_sessions (user_id) VALUES (?)',
//       { replacements: [userId], type: QueryTypes.INSERT }
//     ) as any
//     return { id: result as number }
//   }

//   static async listSessions(userId: number) {
//     return db.query(
//       `SELECT cs.id, cs.cart_id, cs.created_at,
//               (SELECT content FROM chat_messages WHERE session_id = cs.id AND role = 'user' ORDER BY id ASC LIMIT 1)
//                 AS first_message
//        FROM chat_sessions cs
//        WHERE cs.user_id = ?
//        ORDER BY cs.created_at DESC
//        LIMIT 20`,
//       { replacements: [userId], type: QueryTypes.SELECT }
//     )
//   }

//   static async getSession(id: number, userId: number) {
//     const [session] = await db.query(
//       'SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?',
//       { replacements: [id, userId], type: QueryTypes.SELECT }
//     )
//     if (!session) throw new AppError('Session not found', 404, 'NOT_FOUND')

//     const messages = await db.query(
//       'SELECT id, role, content, created_at FROM chat_messages WHERE session_id = ? ORDER BY id ASC',
//       { replacements: [id], type: QueryTypes.SELECT }
//     )
//     return { session, messages }
//   }

//   // Parse user message for budget + item list using Claude
//   static async parseUserIntent(message: string): Promise<ParsedRequest> {
//     const resp = await anthropic.messages.create({
//       model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
//       max_tokens: 512,
//       system: `Extrae del mensaje del usuario: presupuesto (número en CLP), lista de productos con cantidades, y modo de optimización (single_store o multi_store; default: single_store).
// Responde SOLO en JSON con el formato:
// {"budget": number|null, "items": [{"name": string, "quantity": number}], "optimization_mode": "single_store"|"multi_store"}`,
//       messages: [{ role: 'user', content: message }],
//     })
//     const text = resp.content.find(b => b.type === 'text')?.text ?? '{}'
//     try {
//       return JSON.parse(text.replace(/```json|```/g, '').trim())
//     } catch {
//       return { budget: null, items: [], optimization_mode: 'single_store' }
//     }
//   }

//   // Resolve product names to IDs using fuzzy matching
//   static async resolveProducts(
//     items: Array<{ name: string; quantity: number }>,
//     zoneId: number
//   ): Promise<Array<{ product_id: number; quantity: number; name: string }>> {
//     const products = await db.query<{ id: number; name: string }>(
//       'SELECT id, name FROM products ORDER BY name ASC',
//       { type: QueryTypes.SELECT }
//     )

//     const resolved: Array<{ product_id: number; quantity: number; name: string }> = []
//     for (const item of items) {
//       const match = products.find(p => fuzzyMatch(item.name, p.name))
//       if (match) {
//         resolved.push({ product_id: match.id, quantity: item.quantity, name: match.name })
//       }
//     }
//     return resolved
//   }

//   static async processMessage(
//     sessionId: number,
//     userId: number,
//     userMessage: string,
//     io: SocketServer
//   ): Promise<void> {
//     // Verify session ownership
//     const [session] = await db.query<{ user_id: number; cart_id: number | null }>(
//       'SELECT user_id, cart_id FROM chat_sessions WHERE id = ?',
//       { replacements: [sessionId], type: QueryTypes.SELECT }
//     )
//     if (!session || session.user_id !== userId) throw new AppError('Session not found', 404, 'NOT_FOUND')

//     // Save user message
//     const [msgResult] = await db.query(
//       "INSERT INTO chat_messages (session_id, role, content) VALUES (?, 'user', ?)",
//       { replacements: [sessionId, userMessage], type: QueryTypes.INSERT }
//     ) as any

//     // Debit token
//     await TokensService.debit(userId, 1, msgResult as number)

//     // Get user zone
//     const [user] = await db.query<{ zone_id: number | null; name: string }>(
//       'SELECT zone_id FROM users WHERE id = ?',
//       { replacements: [userId], type: QueryTypes.SELECT }
//     )

//     const zoneId = user?.zone_id ?? 1
//     const [zone] = await db.query<{ name: string }>(
//       'SELECT name FROM zones WHERE id = ?',
//       { replacements: [zoneId], type: QueryTypes.SELECT }
//     )

//     // Parse intent
//     const parsed = await ChatService.parseUserIntent(userMessage)
//     let cartId = session.cart_id
//     let cartJson = '[]'
//     let missingJson = '[]'
//     let alternativesJson = '[]'
//     let savingsVsBestSingle: number | undefined

//     if (parsed.items.length > 0 && parsed.budget) {
//       const resolved = await ChatService.resolveProducts(parsed.items, zoneId)

//       if (resolved.length > 0) {
//         const optimizeReq = {
//           zone_id: zoneId,
//           budget: parsed.budget,
//           optimization_mode: parsed.optimization_mode,
//           items: resolved.map(r => ({ product_id: r.product_id, quantity: r.quantity })),
//         }

//         const optimResult = await CartOptimizerService.optimize(optimizeReq)
//         savingsVsBestSingle = optimResult.savings_vs_best_single

//         // Create or update saved cart
//         if (!cartId) {
//           const cart = await CartService.createCart(userId, {
//             name: `Chat ${new Date().toLocaleDateString('es-CL')}`,
//             budget: parsed.budget,
//             optimization_mode: parsed.optimization_mode,
//             source: 'chat',
//             chat_session_id: sessionId,
//           }) as any
//           cartId = cart.id
//           await db.query(
//             'UPDATE chat_sessions SET cart_id = ? WHERE id = ?',
//             { replacements: [cartId, sessionId], type: QueryTypes.UPDATE }
//           )
//         }

//         // Populate cart items
//         await CartService.optimizeCart(cartId!, userId, optimizeReq)

//         cartJson = JSON.stringify(optimResult.cart_items)
//         missingJson = JSON.stringify(optimResult.missing_items)
//       }
//     }

//     // Load conversation history for multi-turn context
//     const history = await db.query<{ role: 'user' | 'assistant'; content: string }>(
//       'SELECT role, content FROM chat_messages WHERE session_id = ? ORDER BY id ASC',
//       { replacements: [sessionId], type: QueryTypes.SELECT }
//     )

//     const systemPrompt = buildSystemPrompt({
//       zone_name: zone?.name ?? 'Chile',
//       optimization_mode: parsed.optimization_mode,
//       cart_json: cartJson,
//       savings_vs_best_single: savingsVsBestSingle,
//       cart_id: cartId,
//       missing_json: missingJson,
//       alternatives_json: alternativesJson,
//     })

//     // Stream response via Socket.io
//     const socketRoom = `session:${sessionId}`
//     let fullResponse = ''

//     const stream = anthropic.messages.stream({
//       model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
//       max_tokens: 1024,
//       system: systemPrompt,
//       messages: history.map(m => ({ role: m.role, content: m.content })),
//     })

//     stream.on('text', (text) => {
//       fullResponse += text
//       io.to(socketRoom).emit('chat:chunk', { text, session_id: sessionId })
//     })

//     const finalMsg = await stream.finalMessage()
//     const modelTokensUsed = finalMsg.usage.output_tokens

//     // Save assistant reply
//     const [assistantMsgResult] = await db.query(
//       "INSERT INTO chat_messages (session_id, role, content) VALUES (?, 'assistant', ?)",
//       { replacements: [sessionId, fullResponse], type: QueryTypes.INSERT }
//     ) as any

//     await TokensService.debit(userId, Math.ceil(modelTokensUsed / 1000), assistantMsgResult as number, modelTokensUsed)

//     io.to(socketRoom).emit('chat:done', {
//       session_id: sessionId,
//       cart_id: cartId,
//       message_id: assistantMsgResult,
//     })
//   }
// }
