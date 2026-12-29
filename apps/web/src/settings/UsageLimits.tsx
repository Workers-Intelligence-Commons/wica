// Usage limits (ADR 0005, ADR 0028): the most an organization or this Wica, and each of their
// people, may spend on models in a month, in US dollars or as a share of the level above.

import type { Cap, ClientResult, SpendingView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Aside, Choice, Failure, Heading, Row, Stack, submitOnEnter } from '../ui/kit.tsx'
import { color, space } from '../ui/theme.ts'
import { Description, Loaded, type Scope, useChanges } from './frame.tsx'

/** The limit of a level and of each of its people, with what they spent this month. */
type Limits = {
  readonly top: SpendingView
  readonly people: readonly (SpendingView & { readonly personId: string; readonly name: string })[]
}

const WRONG = 'Use an amount of 0 or more, or a share between 0 and 100 %.'

const dollars = (amount: number) =>
  amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

export function UsageLimits(props: { readonly scope: Scope }) {
  const { scope } = props
  const client = useWicaClient()
  const organizationId = scope.kind === 'organization' ? scope.id : null
  const limits = useResource(async (c): ClientResult<Limits> => {
    if (organizationId === null) {
      const read = await c.instanceLimits()
      return read.ok
        ? { ...read, value: { top: read.value.instance, people: read.value.people } }
        : read
    }
    const read = await c.organizationLimits(organizationId)
    return read.ok
      ? { ...read, value: { top: read.value.organization, people: read.value.members } }
      : read
  }, organizationId ?? 'instance')
  const name = scope.kind === 'organization' ? scope.name : 'this Wica'
  const organization = scope.kind === 'organization' ? scope.name : undefined
  return (
    <Stack>
      <Description>
        {scope.kind === 'organization'
          ? `The most ${scope.name} and each of its members may spend each month on the keys of ${scope.name}. What someone pays with their own key does not count here. A Wicamarade stops when a limit is reached, and it starts again on the first of the next month.`
          : 'The most everyone together, and each account, may spend each month on the keys of this Wica. What someone pays with their own key does not count here. Limits start again on the first of each month.'}
      </Description>
      <Loaded
        resource={limits}
        label={`Loading the usage limits of ${name}`}
        {...(organization ? { organization } : {})}
      >
        {({ top, people }) => (
          <>
            <Limit
              title={`Limit for ${name}`}
              spending={top}
              shareOf={null}
              organization={organization}
              save={(cap) =>
                organizationId === null
                  ? client.setInstanceCap(cap)
                  : client.setOrganizationCap(organizationId, cap)
              }
              reload={limits.reload}
            />
            <Heading level={3}>{scope.kind === 'organization' ? 'Members' : 'Accounts'}</Heading>
            {people.map((person) => (
              <Limit
                key={person.personId}
                title={`Limit for ${person.name}`}
                spending={person}
                shareOf={
                  scope.kind === 'organization' ? `${scope.name}'s limit` : "this Wica's limit"
                }
                organization={organization}
                save={(cap) =>
                  organizationId === null
                    ? client.setPersonCap(person.personId, cap)
                    : client.setMemberCap(organizationId, person.personId, cap)
                }
                reload={limits.reload}
              />
            ))}
          </>
        )}
      </Loaded>
    </Stack>
  )
}

type Kind = 'amount' | 'share' | 'none'

function Limit(props: {
  readonly title: string
  readonly spending: SpendingView
  /** What a share is a share of, `null` where the limit takes no share. */
  readonly shareOf: string | null
  readonly organization: string | undefined
  readonly save: (cap: Cap | null) => ReturnType<ReturnType<typeof useWicaClient>['setInstanceCap']>
  readonly reload: () => Promise<void>
}) {
  const { cap } = props.spending
  const [kind, setKind] = useState<Kind>(cap === null ? 'none' : cap.kind)
  const [value, setValue] = useState(
    cap === null ? '' : cap.kind === 'amount' ? String(cap.amount) : String(cap.share * 100),
  )
  const [saved, setSaved] = useState(false)
  const changes = useChanges(props.reload, props.organization)
  const options = [
    { value: 'amount' as const, label: 'An amount' },
    ...(props.shareOf ? [{ value: 'share' as const, label: 'A share' }] : []),
    { value: 'none' as const, label: 'No limit' },
  ]
  const save = async () => {
    setSaved(false)
    const number = Number(value.replace(',', '.'))
    if (kind !== 'none' && (value.trim() === '' || !Number.isFinite(number) || number < 0))
      return changes.setFailure(WRONG)
    if (kind === 'share' && number > 100) return changes.setFailure(WRONG)
    const next: Cap | null =
      kind === 'none'
        ? null
        : kind === 'amount'
          ? { kind: 'amount', amount: number }
          : { kind: 'share', share: number / 100 }
    const done = await changes.run(
      () => props.save(next),
      (failure) => (failure._tag === 'InvalidLimit' ? WRONG : null),
    )
    setSaved(done !== null)
  }
  return (
    <View style={styles.limit}>
      <Choice label={props.title} options={options} value={kind} onChange={setKind} />
      {kind === 'none' ? null : (
        <TextInput
          label={
            kind === 'amount'
              ? 'US dollars per month'
              : `Percent of ${props.shareOf ?? 'the limit'}`
          }
          type="number"
          min={0}
          {...(kind === 'share' ? { max: 100 } : {})}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          {...submitOnEnter(() => void save())}
        />
      )}
      <Aside>
        {dollars(props.spending.spent)} spent this month
        {props.spending.limit === null ? '' : `, of ${dollars(props.spending.limit)}`}
      </Aside>
      <Failure>{changes.failure}</Failure>
      <Row gap={space[2]}>
        <Button busy={changes.busy} onClick={() => void save()} label="Save" />
        {saved ? <Aside>Saved.</Aside> : null}
      </Row>
    </View>
  )
}

const styles = StyleSheet.create({
  limit: {
    gap: space[2],
    paddingVertical: space[3],
    borderBottomWidth: 1,
    borderColor: color.line,
  },
})
