export interface LLMMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface LLMProvider {
  /** Streaming: emite chunks de texto */
  stream(
    systemPrompt: string,
    history: LLMMessage[],
    onChunk: (text: string) => void
  ): Promise<{ fullText: string; tokensUsed: number }>

  /** Sin streaming: devuelve texto completo (para parseUserIntent) */
  complete(systemPrompt: string, userMessage: string): Promise<string>
}
