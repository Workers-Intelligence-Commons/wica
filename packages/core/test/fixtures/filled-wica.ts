// The whole of Wica with something of every kind a service can change, share or erase, so that a
// test can run each service on what it acts on (ADR 0056). Ada holds `mine` of each kind alone,
// and shares or runs the others; her agent `agent` was given every one.

import type { Database } from 'bun:sqlite'
import { asPerson } from '../../src/authz/port.ts'
import { credentialRef } from '../../src/connectors/port.ts'
import { modelSecretName } from '../../src/models/port.ts'
import type { Placement } from '../../src/orgs/port.ts'
import type { SecretRef } from '../../src/secrets/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from './whole-wica.ts'

const ADA = { kind: 'person', personId: 'ada' } as const
const ACME = { kind: 'organization', organizationId: 'acme' } as const

/** Where each thing of a kind is. A machine is always its person's, so it has no others. */
export const PLACES: Readonly<Record<string, Placement>> = {
  mine: { owner: ADA, visibility: { level: 'private' } },
  shown: { owner: ADA, visibility: { level: 'organization', organizationId: 'acme' } },
  everyones: { owner: ADA, visibility: { level: 'instance' } },
  acmes: { owner: ACME, visibility: { level: 'organization', organizationId: 'acme' } },
  wicas: { owner: { kind: 'instance' }, visibility: { level: 'instance' } },
}

const did = <T>(result: { readonly ok: boolean; readonly value?: T }) => {
  if (!result.ok) throw new Error(Bun.inspect(result))
}

export async function filled(options: Parameters<typeof whole>[0] = {}): Promise<Whole> {
  const t = await whole(options)
  const { ports } = t
  const at = t.now()
  const client = (t.db as unknown as { $client: Database }).$client
  const secret = async (ref: SecretRef) =>
    did(
      await ports.secrets.put(
        ref,
        {
          kind: 'key',
          nonce: 'n',
          ciphertext: 'c',
          dataKey: { masterKeyId: 'k', wrapped: 'w' },
        },
        at,
      ),
    )
  for (const [name, placement] of Object.entries(PLACES)) {
    did(
      await ports.skills.create({
        id: `skill-${name}`,
        name,
        description: 'Tidies.',
        body: 'Tidy.',
        placement,
        createdBy: 'ada',
        createdAt: at,
        updatedAt: at,
      }),
    )
    const accounts = ['one', 'two'].map((label) => ({
      id: `account-${name}-${label}`,
      connectorId: `connector-${name}`,
      label,
      auth: 'key' as const,
      status: 'ready' as const,
      client: null,
      createdBy: 'ada',
      createdAt: at,
      updatedAt: at,
    }))
    const connector = {
      id: `connector-${name}`,
      name,
      url: 'https://example.com/mcp',
      catalogId: null,
      machineId: null,
      placement,
      accounts,
      createdBy: 'ada',
      createdAt: at,
      updatedAt: at,
    }
    did(await ports.connectors.create(connector as never))
    for (const account of accounts) await secret(credentialRef(connector, account))
    if (placement.owner.kind === 'person') {
      const id = `machine-${name}`
      client.run(
        `INSERT INTO machines (id, owner, name, suite, public_key, created_at)
           VALUES (?, 'ada', ?, 'ed25519', 'key', 1)`,
        [id, name],
      )
      did(
        await ports.banks.make({
          id: `bank-${name}`,
          personId: 'ada',
          name: `bank-${name}`,
          provider: 'anthropic',
          amount: 1_000_000_000,
          perPerson: null,
          step: 1_000_000_000,
          createdAt: at,
        }),
      )
      const { visibility } = placement
      if (visibility.level !== 'private')
        did(
          await ports.access.give('machine', id, {
            to:
              visibility.level === 'instance'
                ? { kind: 'everyone' }
                : { kind: 'organization', organizationId: visibility.organizationId },
            level: 'use',
            givenBy: 'ada',
            givenAt: at,
          }),
        )
    }
    did(
      await ports.models.putServer({
        id: `server-${name}`,
        owner: placement.owner,
        name,
        baseUrl: 'http://127.0.0.1:1/v1',
        api: 'chat-completions',
        machineId: null,
        createdAt: at,
      }),
    )
    await secret({ owner: placement.owner, name: modelSecretName(`server-${name}`) })
    await secret({ owner: placement.owner, name: modelSecretName('anthropic') })
  }
  did(
    await ports.machines.putEndpoint({
      id: 'endpoint-mine',
      owner: 'ada',
      name: 'notes',
      url: 'http://127.0.0.1:1/mcp',
      createdAt: at,
    }),
  )
  did(await ports.machines.putLocalServer('ada', { name: 'files', command: 'true', args: [] }))
  for (const provider of ['google', 'github'])
    did(await ports.auth.people.link('ada', { provider, subject: 's' }, at))
  did(
    await ports.auth.signUp.invite({
      email: 'eve@example.com',
      invitedBy: 'ada',
      invitedAt: at,
    } as never),
  )
  const given = await t.wica.services.byPerson(asPerson('ada'), 'set_agent_grants', {
    agent: t.agent,
    connectors: Object.keys(PLACES).map((name) => `connector-${name}`),
    machines: null,
    skills: null,
    models: null,
  })
  if (given instanceof Refusal) throw new Error(given.reason ?? given.error)
  const text = await t.wica.services.byPerson(asPerson('ada'), 'write_on_shelf', {
    conversation: t.agent,
    name: 'Letter',
    text: 'Dear all',
  })
  if (text instanceof Refusal) throw new Error(text.reason ?? text.error)
  return t
}

/** What the fields of a service's input name, on the things at `place`. */
export function inputOf(
  t: Whole,
  service: { readonly name: string; readonly input: Readonly<Record<string, unknown>> },
  place: string,
): Record<string, unknown> {
  const [thing] = JSON.parse(t.read(['shelf_things'])['shelf_things'] ?? '[]') as { id: string }[]
  const known: Record<string, unknown> = {
    thing: thing?.id,
    things: thing && [thing.id],
    agent: t.other,
    conversation: t.other,
    skill: `skill-${place}`,
    connector: `connector-${place}`,
    account: `account-${place}-one`,
    machine: service.name.endsWith('_connector') ? undefined : `machine-${place}`,
    endpoint: 'endpoint-mine',
    server: `server-${place}`,
    bank: `bank-${place}`,
    room: t.other,
    amount: 5,
    provider: service.name === 'remove_sign_in_method' ? 'google' : 'anthropic',
    subject: 's',
    service: 'github',
    clientId: 'client',
    email: 'eve@example.com',
    person: 'bob',
    organization: 'acme',
    timer: 'timer',
    name:
      service.name.includes('local_server') && !service.name.startsWith('set')
        ? 'files'
        : 'new-name',
    label: 'three',
    title: 'Title',
    note: 'Note',
    inMinutes: 60,
    text: 'Text',
    body: 'Body',
    description: 'Description',
    command: 'false',
    args: [],
    baseUrl: 'http://127.0.0.1:1/v1',
    api: 'responses',
    cap: { kind: 'amount', amount: 5 },
    daily: 5,
    mode: 'open',
    theme: 'dark',
    language: 'fr',
    system: 'fr',
    stopped: true,
    targets: [],
    code: 'CODE-CODE',
    id: 'new-id',
  }
  return Object.fromEntries(
    Object.keys((service.input.properties ?? {}) as object).flatMap((field) =>
      known[field] === undefined ? [] : [[field, known[field]]],
    ),
  )
}
