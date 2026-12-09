// Where a person makes an API key, for the providers most people connect, so that the window that
// asks for a key leads there in one click. A provider not listed here gets no link.

export const KEY_PAGES: Readonly<Record<string, string>> = {
  anthropic: 'https://console.anthropic.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  google: 'https://aistudio.google.com/apikey',
  mistral: 'https://console.mistral.ai/api-keys',
  openrouter: 'https://openrouter.ai/keys',
  groq: 'https://console.groq.com/keys',
  deepseek: 'https://platform.deepseek.com/api_keys',
  huggingface: 'https://huggingface.co/settings/tokens',
}

/** The providers set apart at the top of the list, in this order, after those connected. */
export const KNOWN_PROVIDERS: readonly string[] = [
  'anthropic',
  'openai',
  'google',
  'github-copilot',
  'mistral',
  'openrouter',
  'deepseek',
  'xai',
]
