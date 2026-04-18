import type { LLMProvider, LLMMessage } from './llm.interface'

const OLLAMA_BASE = process.env.OLLAMA_URL ?? 'http://localhost:11434'
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? 'llama3.2'

/**
 * Proveedor Ollama — corre modelos localmente, sin costo ni API key.
 *
 * Instalación:
 *   curl -fsSL https://ollama.com/install.sh | sh
 *   ollama pull llama3.2        # ~2 GB, buen español
 *   ollama pull mistral         # ~4 GB, excelente para instrucciones
 *   ollama pull qwen2.5:7b      # ~4.7 GB, muy bueno en español
 *
 * Cuando corres en Docker, OLLAMA_URL debe apuntar al host:
 *   OLLAMA_URL=http://host.docker.internal:11434  (Mac/Windows)
 *   OLLAMA_URL=http://172.17.0.1:11434            (Linux)
 */
export class OllamaProvider implements LLMProvider {
  async stream(
    systemPrompt: string,
    history: LLMMessage[],
    onChunk: (text: string) => void
  ): Promise<{ fullText: string; tokensUsed: number }> {
    const messages = [
      { role: 'system', content: systemPrompt },
      ...history,
    ]

    const response = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages,
        stream: true,
        options: {
          temperature: 0.7,
          num_predict: 1024,
        },
      }),
    })

    if (!response.ok) {
      const err = await response.text()
      throw new Error(`Ollama error ${response.status}: ${err}`)
    }

    let fullText = ''
    let tokensUsed = 0
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      const lines = decoder.decode(value).split('\n').filter(Boolean)
      for (const line of lines) {
        try {
          const json = JSON.parse(line)
          if (json.message?.content) {
            fullText += json.message.content
            onChunk(json.message.content)
          }
          // Ollama reporta tokens al final del stream
          if (json.done && json.eval_count) {
            tokensUsed = json.eval_count
          }
        } catch {
          // línea incompleta, ignorar
        }
      }
    }

    return { fullText, tokensUsed }
  }

  async complete(systemPrompt: string, userMessage: string): Promise<string> {
    const response = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
        stream: false,
        options: { temperature: 0.1 }, // baja temperatura para parseo JSON
      }),
    })

    if (!response.ok) {
      throw new Error(`Ollama error ${response.status}: ${await response.text()}`)
    }

    const data = await response.json()
    return data.message?.content ?? ''
  }
}
