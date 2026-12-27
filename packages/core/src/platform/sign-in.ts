// The sign-in methods that run on every platform, for the composition roots (ADR 0016).
export { accountsSignIn, type AccountsOptions } from '../auth/adapters/accounts/method.ts'
export {
  appleSignIn,
  githubSignIn,
  googleSignIn,
  microsoftSignIn,
  oidcSignIn,
} from '../auth/adapters/oauth-client/presets.ts'
