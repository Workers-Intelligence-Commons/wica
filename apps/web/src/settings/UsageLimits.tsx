// Usage limits (ADR 0005, ADR 0028): the most an organization or this Wica, and each of their
// people, may spend on models in a month, in US dollars or as a share of the level above.

import type { Cap, ClientResult, SpendingView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { say, useWords } from '../language/i18n.ts'
import { dollars } from '../language/format.ts'
import { Aside, Choice, Failure, Heading, Row, Stack, submitOnEnter } from '../ui/kit.tsx'
import { color, space } from '../ui/theme.ts'
import { Description, Loaded, type Scope, useChanges } from './frame.tsx'

/** The limit of a level and of each of its people, with what they spent this month. */
type Limits = {
  readonly top: SpendingView
  readonly people: readonly (SpendingView & { readonly personId: string; readonly name: string })[]
}

const wrong = () => say('settings:limitWrong')

const money = dollars()

export function UsageLimits(props: { readonly scope: Scope }) {
  const t = useWords()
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
  const organization = scope.kind === 'organization' ? scope.name : undefined
  return (
    <Stack>
      <Description>
        {scope.kind === 'organization'
          ? t('settings:limitsOfOrganization', { name: scope.name })
          : t('settings:limitsOfWica')}
      </Description>
      <Loaded
        resource={limits}
        label={
          scope.kind === 'organization'
            ? t('settings:limitsLoading', { name: scope.name })
            : t('settings:limitsLoadingHere')
        }
        {...(organization ? { organization } : {})}
      >
        {({ top, people }) => (
          <>
            <Limit
              title={
                scope.kind === 'organization'
                  ? t('settings:limitFor', { name: scope.name })
                  : t('settings:limitForHere')
              }
              spending={top}
              shareLabel={null}
              organization={organization}
              save={(cap) =>
                organizationId === null
                  ? client.setInstanceCap(cap)
                  : client.setOrganizationCap(organizationId, cap)
              }
              reload={limits.reload}
            />
            <Heading level={3}>
              {scope.kind === 'organization'
                ? t('settings:limitsMembers')
                : t('settings:limitsAccounts')}
            </Heading>
            {people.map((person) => (
              <Limit
                key={person.personId}
                title={t('settings:limitFor', { name: person.name })}
                spending={person}
                shareLabel={
                  scope.kind === 'organization'
                    ? t('settings:percentOf', { name: scope.name })
                    : t('settings:percentOfWica')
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
  /** The name of the field of a share, `null` where the limit takes no share. */
  readonly shareLabel: string | null
  readonly organization: string | undefined
  readonly save: (cap: Cap | null) => ReturnType<ReturnType<typeof useWicaClient>['setInstanceCap']>
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const { cap } = props.spending
  const [kind, setKind] = useState<Kind>(cap === null ? 'none' : cap.kind)
  const [value, setValue] = useState(
    cap === null ? '' : cap.kind === 'amount' ? String(cap.amount) : String(cap.share * 100),
  )
  const [saved, setSaved] = useState(false)
  const changes = useChanges(props.reload, props.organization)
  const options = [
    { value: 'amount' as const, label: t('settings:limitAmount') },
    ...(props.shareLabel ? [{ value: 'share' as const, label: t('settings:limitShare') }] : []),
    { value: 'none' as const, label: t('settings:limitNone') },
  ]
  const save = async () => {
    setSaved(false)
    const number = Number(value.replace(',', '.'))
    if (kind !== 'none' && (value.trim() === '' || !Number.isFinite(number) || number < 0))
      return changes.setFailure(wrong())
    if (kind === 'share' && number > 100) return changes.setFailure(wrong())
    const next: Cap | null =
      kind === 'none'
        ? null
        : kind === 'amount'
          ? { kind: 'amount', amount: number }
          : { kind: 'share', share: number / 100 }
    const done = await changes.run(
      () => props.save(next),
      (failure) => (failure._tag === 'InvalidLimit' ? wrong() : null),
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
              ? t('settings:dollarsPerMonth')
              : (props.shareLabel ?? t('settings:percentOfLimit'))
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
        {props.spending.limit === null
          ? t('settings:spent', { spent: money(props.spending.spent) })
          : t('settings:spentOf', {
              spent: money(props.spending.spent),
              limit: money(props.spending.limit),
            })}
      </Aside>
      <Failure>{changes.failure}</Failure>
      <Row gap={space[2]}>
        <Button busy={changes.busy} onClick={() => void save()} label={t('settings:save')} />
        {saved ? <Aside>{t('settings:saved')}</Aside> : null}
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
