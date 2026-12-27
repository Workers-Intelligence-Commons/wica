// Imported as a file, a WebAssembly program is its path.
declare module '*.wasm' {
  const path: string
  export default path
}
