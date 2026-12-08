import { authStoresConformance } from '../../src/auth/conformance.ts'
import { databases } from '../storage.ts'

authStoresConformance(databases)
