// The senders of the hub's emails (ADR 0021), for the composition roots: Cloudflare's email
// service, through a Worker's binding. SMTP needs TCP sockets and is in `smtp.ts`.
export type { Email, EmailFailure, EmailSender } from '../email/port.ts'
export {
  type CloudflareEmailOptions,
  cloudflareSender,
  type SendEmailBinding,
} from '../email/adapters/cloudflare/sender.ts'
