import { emailSenderConformance } from '../../src/email/conformance.ts'
import { fakeSmtp } from './fake-smtp.ts'

emailSenderConformance({ smtp: () => fakeSmtp({ security: 'none' }) })
