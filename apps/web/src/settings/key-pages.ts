// Where a person makes an API key, for the providers Wica offers (ADR 0050), so that the window
// that asks for a key leads there in one click. A provider not listed here gets no link.

export const KEY_PAGES: Readonly<Record<string, string>> = {
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://platform.claude.com/settings/keys',
  google: 'https://aistudio.google.com/apikey',
  xai: 'https://console.x.ai',
  'opencode-go': 'https://opencode.ai/auth',
  openrouter: 'https://openrouter.ai/keys',
}
