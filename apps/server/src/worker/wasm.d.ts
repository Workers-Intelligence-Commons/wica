// Wrangler loads a `.wasm` file as its compiled module.
declare module '*.wasm' {
  const program: WebAssembly.Module
  export default program
}
