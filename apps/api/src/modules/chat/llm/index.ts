import type { LLMProvider } from './llm.interface'
import { AnthropicProvider } from './anthropic.provider'
import { OllamaProvider } from './ollama.provider'

/**
 * Selecciona el proveedor según LLM_PROVIDER en .env
 *
 * Valores válidos:
 *   LLM_PROVIDER=anthropic   (default, requiere ANTHROPIC_API_KEY)
 *   LLM_PROVIDER=ollama      (local, sin API key)
 */
export function getLLMProvider(): LLMProvider {
  const provider = process.env.LLM_PROVIDER ?? 'anthropic'

  switch (provider) {
    case 'ollama':
      return new OllamaProvider()
    case 'anthropic':
      return new AnthropicProvider()
    default:
      throw new Error(
        `LLM_PROVIDER="${provider}" no reconocido. Valores válidos: anthropic, ollama`
      )
  }
}
