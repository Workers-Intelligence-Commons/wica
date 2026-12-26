// The engines that run the scripts of agents (ADR 0072), for the composition roots.
export { inPlaceScripts } from '../scripts/adapters/in-place/scripts.ts'
export {
  processScripts,
  type ScriptProcess,
  serveScripts,
} from '../scripts/adapters/process/scripts.ts'
