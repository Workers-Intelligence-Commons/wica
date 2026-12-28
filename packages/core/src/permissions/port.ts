// The contract of the permissions module (ADR 0084): what may go ahead without asking a person. An
// answer is set at one of five levels, for everything there or for one service, one machine or one
// action, and this module says which one holds for a call. Whether the call may be made at all is
// the authorization's question, which is asked apart.

export * from './answers.ts'
export * from './deciding.ts'
export * from './programs.ts'
export * from './store.ts'
