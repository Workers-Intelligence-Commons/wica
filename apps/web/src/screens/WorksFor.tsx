// Who a new agent or conversation works for: the person, or one of their organizations, which then
// pays for its models and whose limits it counts against.

import { useAccount } from '@workers-intelligence-commons/wica-react'
import { useWords } from '../language/i18n.ts'
import { startsWorkFor } from '../settings/tree.ts'
import { Choice } from '../ui/kit.tsx'

/** The choice, shown only to a person in an organization whose role lets them start work for it. */
export function WorksFor(props: {
  /** The organization chosen, `null` for the person. */
  readonly value: string | null
  readonly onChange: (organizationId: string | null) => void
  readonly hint: string
}) {
  const t = useWords()
  const account = useAccount()
  const organizations =
    account.state === 'ready'
      ? account.value.organizations.filter((o) => startsWorkFor(o.role))
      : []
  if (organizations.length === 0) return null
  return (
    <Choice
      label={t('setup:worksFor')}
      hint={props.hint}
      options={[
        { value: '', label: t('setup:yourself') },
        ...organizations.map((o) => ({ value: o.id, label: o.name })),
      ]}
      value={props.value ?? ''}
      onChange={(value) => props.onChange(value === '' ? null : value)}
    />
  )
}
