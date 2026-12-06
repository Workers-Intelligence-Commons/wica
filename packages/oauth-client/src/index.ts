// The OAuth 2.1 client of the hub's own clients that run on a computer, such as the command line
// (ADR 0016): it signs in through the browser, keeps the tokens of each hub in one file, and gives
// the hub's client requests and sockets that carry them.

export { type HubAccess, saveTokens, tokensFor, withHeaders, withTokens } from './credentials.ts'
export { type HubTokens, refresh, signIn, type SignInFailure, type SignInOptions } from './oauth.ts'
