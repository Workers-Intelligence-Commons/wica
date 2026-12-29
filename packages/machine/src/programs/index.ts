// What the programs that put Wica on a computer share (ADR 0090): the desktop application and the
// command line both join this computer to a Wica, sign in to it and serve an editor. Each says who
// answers the questions of an agent, and where its Wica is.

export { serveEditor } from './acp/index.ts'
export { openBrowser } from './browser.ts'
export { editor, type EditorOptions, type Reached, reachSignedIn, refuseEditor } from './editor.ts'
export {
  type FileFailure,
  type FileResult,
  isRecord,
  readJson,
  removeFile,
  writeJson,
} from './json-files/index.ts'
export {
  attachFolderTightened,
  causeOf,
  connectionLine,
  listenFailure,
  pairingFailure,
  seconds,
  settingsWriteFailure,
  signInFailure,
  startFailure,
} from './messages.ts'
export { saveTokens, tokensFor, withHeaders, type WicaAccess } from './oauth-client/index.ts'
export { type ProgramPaths, programPaths } from './paths.ts'
export { duration, login, type LoginOptions, noBrowserHere, readLine } from './login.ts'
export { ONLINE, type PlaceFailure, wicaAt, type WicaPlace, writtenAddress } from './place.ts'
export { type Claim, claimPidFile, runningPid } from './single.ts'
export { SUITES } from './suites.ts'
export { lineIn, requestIn, terminalLanguage } from './texts/texts.ts'
