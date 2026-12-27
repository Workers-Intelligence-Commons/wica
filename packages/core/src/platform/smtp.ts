// The SMTP sender of Wica's emails (ADR 0021), which needs TCP sockets: for Compose and the
// local server, not for Cloudflare.
export { type SmtpOptions, smtpSender } from '../email/adapters/smtp/sender.ts'
