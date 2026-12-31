// The models whose prices are for prompts up to a size, and what longer ones multiply every price by.
// The descriptions of the providers say it in words beside their prices, not in their data.

const LONG_PROMPTS: readonly (readonly [
  RegExp,
  { readonly over: number; readonly times: number },
])[] = [
  [/^anthropic\/claude-haiku-5-5$/u, { over: 100_000, times: 5 }],
  [/^xai\//u, { over: 200_000, times: 2 }],
]

export const longPromptOf = (
  model: string,
): { readonly over: number; readonly times: number } | undefined =>
  LONG_PROMPTS.find(([name]) => name.test(model))?.[1]
