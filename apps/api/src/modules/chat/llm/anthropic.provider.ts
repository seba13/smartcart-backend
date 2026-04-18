import Anthropic from '@anthropic-ai/sdk'
import type { LLMProvider, LLMMessage } from './llm.interface'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

export class AnthropicProvider implements LLMProvider {
  async stream(
    systemPrompt: string,
    history: LLMMessage[],
    onChunk: (text: string) => void
  ): Promise<{ fullText: string; tokensUsed: number }> {
    let fullText = ''

    const stream = anthropic.messages.stream({
      model: process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-20250514',
      max_tokens: 1024,
      system: systemPrompt,
      messages: history.map(m => ({ role: m.role, content: m.content })),
    })

    stream.on('text', (text) => {
      fullText += text
      onChunk(text)
    })

    const finalMsg = await stream.finalMessage()
    return {
      fullText,
      tokensUsed: finalMsg.usage.output_tokens,
    }
  }

  async complete(systemPrompt: string, userMessage: string): Promise<string> {
    const resp = await anthropic.messages.create({
      model: process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-20250514',
      max_tokens: 512,
      system: systemPrompt,
      messages: [{ role: 'user', content: userMessage }],
    })
    return resp.content.find(b => b.type === 'text')?.text ?? ''
  }
}
