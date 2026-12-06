// The SMTP sender of the hub's emails (ADR 0021), which needs TCP sockets: for Compose and the
// local hub, not for Cloudflare.
export { type SmtpOptions, smtpSender } from '../email/adapters/smtp/sender.ts'
