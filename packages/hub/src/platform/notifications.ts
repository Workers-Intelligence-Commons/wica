// The channels that carry notifications to people, the same on every platform.
export { emailChannel, type EmailMessage } from '../agents/adapters/email/channel.ts'
export { ntfyChannel } from '../agents/adapters/ntfy/channel.ts'
export { type VapidKeys, webPushChannel } from '../agents/adapters/web-push/channel.ts'
