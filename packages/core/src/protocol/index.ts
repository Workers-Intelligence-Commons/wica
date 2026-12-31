// The protocol between Wica and its machines. It uses only web-standard APIs, because Wica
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
  ForwardBodyError,
  type ForwardFailure,
  type ForwardHandler,
  type ForwardHead,
  type ForwardMessage,
  type ForwardOptions,
  type ForwardRefusal,
  type ForwardRequest,
  ForwardRequester,
  ForwardResponder,
  type ForwardResponse,
  type ForwardResponseHead,
  type HeaderList,
  type RedirectMode,
  type SendMessage,
} from './forwarding.ts'
export {
  chooseVersion,
  decodeForwardMessage,
  decodeFrame,
  encodeForwardMessage,
  encodeFrame,
  type Frame,
  isLocalServers,
  type LocalServerConfig,
  type MachineDescription,
  offeredVersions,
  PROTOCOL_VERSIONS,
  REFUSAL_CODE,
  type RefusalReason,
  type RotationRefusal,
  type SessionFrame,
  subprotocol,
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
  SHOW_NOTIFICATIONS,
  type ProcessTask,
  startedTaskId,
  type TaskStatus,
} from './tools.ts'
