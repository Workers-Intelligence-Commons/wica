// The OAuth 2.1 client of Wica's own clients that run on a computer, such as the command line
// (ADR 0016): it signs in through the browser, keeps the tokens of each server in one file, and gives
// Wica's client requests and sockets that carry them.

export { type WicaAccess, saveTokens, tokensFor, withHeaders, withTokens } from './credentials.ts'
export {
  type WicaTokens,
  refresh,
  SIGN_IN_TIMEOUT_MS,
  signIn,
  type SignInFailure,
  type SignInOptions,
} from './oauth.ts'
