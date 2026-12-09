import { and, asc, eq, gt, inArray, isNull, lt, ne, or } from 'drizzle-orm'
import { visibilityKey, visibleKeys } from '../../../orgs/port.ts'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { MachineStore } from '../../port.ts'
import {
  backgroundCallRow,
  descriptionText,
  toBackgroundCall,
  toLocalServer,
  toMachine,
  toPairing,
  toTask,
} from '../rows.ts'
import {
  machineBackgroundCalls,
  machineEndpoints,
  machineLocalServers,
  machinePairings,
  machines,
  machineTasks,
} from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable' as const, cause })

export function postgresMachineStore(db: PostgresDatabase): MachineStore {
  return {
    async createPairing(pairing) {
      try {
        const rows = await db
          .insert(machinePairings)
          .values({ ...pairing, description: descriptionText(pairing.description) })
          .onConflictDoNothing()
          .returning({ id: machinePairings.id })
        return rows.length === 1 ? ok(undefined) : fail({ _tag: 'CodeTaken' })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async pairing(id) {
      try {
        const [row] = await db.select().from(machinePairings).where(eq(machinePairings.id, id))
        return ok(row ? toPairing(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async pairingByCode(code) {
      try {
        const [row] = await db.select().from(machinePairings).where(eq(machinePairings.code, code))
        return ok(row ? toPairing(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async closePairing(id, now) {
      try {
        await db
          .update(machinePairings)
          .set({ expiresAt: now })
          .where(
            and(
              eq(machinePairings.id, id),
              isNull(machinePairings.machineId),
              gt(machinePairings.expiresAt, now),
            ),
          )
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async approvePairing({ code, owner, machineId, now }) {
      try {
        // Claiming the pairing first makes a second approval find it closed.
        const [claimed] = await db
          .update(machinePairings)
          .set({ machineId })
          .where(
            and(
              eq(machinePairings.code, code),
              isNull(machinePairings.machineId),
              gt(machinePairings.expiresAt, now),
            ),
          )
          .returning()
        if (claimed === undefined) {
          const [row] = await db
            .select({ id: machinePairings.id })
            .from(machinePairings)
            .where(eq(machinePairings.code, code))
          return fail(row ? { _tag: 'PairingClosed' } : { _tag: 'NotFound' })
        }
        try {
          const [machine] = await db
            .insert(machines)
            .values({
              id: machineId,
              owner,
              name: claimed.name,
              suite: claimed.suite,
              publicKey: claimed.publicKey,
              description: claimed.description,
              createdAt: now,
              lastSeenAt: null,
              bootId: null,
            })
            .returning()
          if (machine === undefined) throw new Error('the insert returned no row')
          return ok({ machine: toMachine(machine), pairing: toPairing(claimed) })
        } catch (cause) {
          await db
            .update(machinePairings)
            .set({ machineId: null })
            .where(eq(machinePairings.id, claimed.id))
          return unavailable(cause)
        }
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async machine(id) {
      try {
        const [row] = await db.select().from(machines).where(eq(machines.id, id))
        return ok(row ? toMachine(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async machines(owner) {
      try {
        const rows = await db
          .select()
          .from(machines)
          .where(eq(machines.owner, owner))
          .orderBy(asc(machines.name), asc(machines.id))
        return ok(rows.map(toMachine))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async machinesFor(personId, organizationIds) {
      try {
        const rows = await db
          .select()
          .from(machines)
          .where(
            or(
              eq(machines.owner, personId),
              inArray(machines.visibility, visibleKeys(organizationIds)),
            ),
          )
          .orderBy(asc(machines.name), asc(machines.id))
        return ok(rows.map(toMachine))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setMachineVisibility(owner, id, visibility) {
      try {
        const [row] = await db
          .update(machines)
          .set({ visibility: visibilityKey(visibility) })
          .where(and(eq(machines.owner, owner), eq(machines.id, id)))
          .returning()
        return row ? ok(toMachine(row)) : fail({ _tag: 'NotFound' })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async removeMachine(owner, id) {
      try {
        const removed = await db
          .delete(machines)
          .where(and(eq(machines.owner, owner), eq(machines.id, id)))
          .returning({ id: machines.id })
        if (removed.length === 0) return fail({ _tag: 'NotFound' })
        await db.delete(machineTasks).where(eq(machineTasks.machineId, id))
        await db.delete(machinePairings).where(eq(machinePairings.machineId, id))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async rotateKey({ id, from, suite, publicKey }) {
      try {
        const [row] = await db
          .update(machines)
          .set({ suite, publicKey })
          .where(and(eq(machines.id, id), eq(machines.publicKey, from)))
          .returning()
        if (row) return ok(toMachine(row))
        const [exists] = await db
          .select({ id: machines.id })
          .from(machines)
          .where(eq(machines.id, id))
        return fail(exists ? { _tag: 'KeyChanged' } : { _tag: 'NotFound' })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async recordConnection({ id, bootId, description, now }) {
      try {
        const [row] = await db
          .update(machines)
          .set({ bootId, description: descriptionText(description), lastSeenAt: now })
          .where(eq(machines.id, id))
          .returning({ id: machines.id })
        if (row === undefined) return fail({ _tag: 'NotFound' })
        const gone = await db
          .delete(machineTasks)
          .where(and(eq(machineTasks.machineId, id), ne(machineTasks.bootId, bootId)))
          .returning()
        return ok({ gone: gone.map(toTask) })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async putLocalServer(owner, server) {
      try {
        const values = { command: server.command, args: JSON.stringify(server.args) }
        await db
          .insert(machineLocalServers)
          .values({ owner, name: server.name, ...values })
          .onConflictDoUpdate({
            target: [machineLocalServers.owner, machineLocalServers.name],
            set: values,
          })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async localServers(owner) {
      try {
        const rows = await db
          .select()
          .from(machineLocalServers)
          .where(eq(machineLocalServers.owner, owner))
          .orderBy(asc(machineLocalServers.name))
        return ok(rows.map(toLocalServer))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async removeLocalServer(owner, name) {
      try {
        const removed = await db
          .delete(machineLocalServers)
          .where(and(eq(machineLocalServers.owner, owner), eq(machineLocalServers.name, name)))
          .returning({ name: machineLocalServers.name })
        return removed.length === 0 ? fail({ _tag: 'NotFound' }) : ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async recordTask(task) {
      try {
        await db.insert(machineTasks).values(task).onConflictDoNothing()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async tasks(machineId) {
      try {
        const rows = await db
          .select()
          .from(machineTasks)
          .where(eq(machineTasks.machineId, machineId))
          .orderBy(asc(machineTasks.createdAt), asc(machineTasks.taskId))
        return ok(rows.map(toTask))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async putEndpoint(endpoint) {
      try {
        await db
          .insert(machineEndpoints)
          .values(endpoint)
          .onConflictDoUpdate({
            target: machineEndpoints.id,
            set: { name: endpoint.name, url: endpoint.url },
          })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async recordBackgroundCall(call) {
      try {
        const rows = await db
          .insert(machineBackgroundCalls)
          .values(backgroundCallRow(call))
          .onConflictDoNothing()
          .returning({ callId: machineBackgroundCalls.callId })
        return ok({ created: rows.length === 1 })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async markBackgroundCallSent(conversationId, callId, at) {
      try {
        const call = and(
          eq(machineBackgroundCalls.conversationId, conversationId),
          eq(machineBackgroundCalls.callId, callId),
        )
        const rows = await db
          .update(machineBackgroundCalls)
          .set({ sentAt: at })
          .where(and(call, isNull(machineBackgroundCalls.sentAt)))
          .returning({ callId: machineBackgroundCalls.callId })
        if (rows.length === 1) return ok(true)
        const [kept] = await db
          .select({ callId: machineBackgroundCalls.callId })
          .from(machineBackgroundCalls)
          .where(call)
        return kept ? ok(false) : fail({ _tag: 'NotFound' })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async claimBackgroundCall(conversationId, callId, holder, until, now) {
      try {
        const rows = await db
          .update(machineBackgroundCalls)
          .set({ holder, heldUntil: until })
          .where(
            and(
              eq(machineBackgroundCalls.conversationId, conversationId),
              eq(machineBackgroundCalls.callId, callId),
              or(
                isNull(machineBackgroundCalls.holder),
                eq(machineBackgroundCalls.holder, holder),
                lt(machineBackgroundCalls.heldUntil, now),
              ),
            ),
          )
          .returning({ callId: machineBackgroundCalls.callId })
        return ok(rows.length === 1)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async removeBackgroundCall(conversationId, callId) {
      try {
        await db
          .delete(machineBackgroundCalls)
          .where(
            and(
              eq(machineBackgroundCalls.conversationId, conversationId),
              eq(machineBackgroundCalls.callId, callId),
            ),
          )
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async endpoint(id) {
      try {
        const [row] = await db.select().from(machineEndpoints).where(eq(machineEndpoints.id, id))
        return ok(row ? { ...row } : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async endpoints(owner) {
      try {
        const rows = await db
          .select()
          .from(machineEndpoints)
          .where(eq(machineEndpoints.owner, owner))
          .orderBy(asc(machineEndpoints.name), asc(machineEndpoints.id))
        return ok(rows.map((row) => ({ ...row })))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async removeEndpoint(owner, id) {
      try {
        const removed = await db
          .delete(machineEndpoints)
          .where(and(eq(machineEndpoints.owner, owner), eq(machineEndpoints.id, id)))
          .returning({ id: machineEndpoints.id })
        return removed.length === 0 ? fail({ _tag: 'NotFound' }) : ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async backgroundCalls() {
      try {
        const rows = await db
          .select()
          .from(machineBackgroundCalls)
          .orderBy(
            asc(machineBackgroundCalls.deadline),
            asc(machineBackgroundCalls.conversationId),
            asc(machineBackgroundCalls.callId),
          )
        return ok(rows.map(toBackgroundCall))
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
