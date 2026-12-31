// What Wica takes of the adapter of providers without calling a model: their descriptions, their lists
// of models and the check of a key. The call itself is made in `spending/calls.ts` alone (ADR 0088).

export {
  anthropic,
  checkCredential,
  genericProvider,
  google,
  listModels,
  mistral,
  openai,
  opencodeGo,
  openrouter,
  xai,
} from '@workers-intelligence-commons/multi-provider'
