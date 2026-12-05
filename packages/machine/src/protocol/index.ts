// The protocol between the hub and its machines. It uses only web-standard APIs, because the hub
// runs it on Cloudflare Workers.

export { fromBase64Url, randomBytes, toBase64Url } from './bytes.ts'
export {
  type Channel,
  connectTranscript,
  pairingMessage,
  plainChannel,
  rotationMessage,
  sealedChannel,
} from './channel.ts'
export {
  type Frame,
  isLocalServers,
  type LocalServerConfig,
  type MachineDescription,
  PROTOCOL_VERSION,
  parseFrame,
  REFUSAL_CODE,
  type RefusalReason,
  type RotationRefusal,
  type SessionFrame,
} from './frames.ts'
export {
  type FrameSocket,
  HEARTBEAT_LOST,
  PROTOCOL_ERROR,
  Wire,
  type WireHandlers,
  WireTransport,
} from './wire.ts'
export {
  FAILURE_META,
  MACHINE_TOOLS,
  type ProcessTask,
  startedTaskId,
  type TaskStatus,
} from './tools.ts'
