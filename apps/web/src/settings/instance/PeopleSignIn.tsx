// How people come in to this Wica (ADR 0081): the variables of its server choose it, so this only
// shows it. Behind an SSO, the directory of the company may also create and remove people (SCIM),
// with a token made here and shown once.

import type { ScimGroupView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useWords } from '../../language/i18n.ts'
import { Words } from '../../language/Words.tsx'
import { LinkButton } from '../../Link.tsx'
import { Form, useFields } from '../../signing/form.tsx'
import {
  Choice,
  Failure,
  Heading,
  Help,
  Ledger,
  P,
  Row,
  RowItem,
  Rows,
  RowWords,
  Spacer,
  Stack,
  submitOnEnter,
} from '../../ui/kit.tsx'
import { space, text } from '../../ui/theme.ts'
import { WebText } from '../../ui/web.ts'
import { Confirm, Description, Fold, useChanges, useConfirm } from '../frame.tsx'
import { ROLE_TITLES } from '../tree.ts'
import { type InstanceSection, Problem, saidBy, useCheck } from './frame.tsx'
import { Visitors } from './Visitors.tsx'

export function PeopleSignIn(props: InstanceSection) {
  if (props.settings.signIn === null) return null
  return (
    <Stack>
      <Way {...props} />
      <Visitors {...props} />
    </Stack>
  )
}

function Way({ settings, reload }: InstanceSection) {
  const t = useWords()
  const { signIn, email } = settings
  if (signIn === null) return null
  if (signIn.sso === null)
    return (
      <Stack>
        <Description>
          {email === null ? t('instance:wayNoEmail') : t('instance:wayEmail')}
        </Description>
        {email === null ? (
          <Row>
            <LinkButton
              look="ink"
              to={{ page: 'settings', place: { group: 'wica', section: 'email' } }}
              label={t('instance:setUpEmails')}
            />
          </Row>
        ) : null}
        <Fold title={t('instance:companyInstead')}>
          <P>
            <Words of="instance:companyHow" parts={{ c: <Ledger /> }} />
          </P>
        </Fold>
      </Stack>
    )
  return <BySso settings={settings} reload={reload} sso={signIn.sso} />
}

function BySso({
  settings,
  reload,
  sso,
}: InstanceSection & {
  readonly sso: NonNullable<NonNullable<InstanceSection['settings']['signIn']>['sso']>
}) {
  const t = useWords()
  const check = useCheck('sso', true, sso.url)
  return (
    <Stack>
      <Problem check={check} meanwhile={t('instance:ssoMeanwhile')} />
      <Description>{t('instance:ssoAbout')}</Description>
      <Rows>
        {(
          [
            [t('instance:ssoAddress'), sso.url],
            [t('instance:ssoClient'), sso.clientId],
            [t('instance:ssoReturn'), sso.returnAddress],
          ] as const
        ).map(([name, value]) => (
          <RowItem key={name}>
            <RowWords>
              <WebText style={text.cue}>{name}</WebText>
              <Ledger style={styles.long}>{value}</Ledger>
            </RowWords>
          </RowItem>
        ))}
      </Rows>
      <Directory settings={settings} reload={reload} />
    </Stack>
  )
}

function Directory({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  const changes = useChanges(reload)
  const [token, setToken] = useState<string | null>(null)
  const { scim } = settings
  const removal = useConfirm<true>(() => client.removeScim(), reload)
  const renewal = useConfirm<true>(async () => {
    const made = await client.makeScimToken()
    if (made.ok) setToken(made.value.token)
    return made
  }, reload)
  const make = async () => {
    if (changes.busy) return
    const made = await changes.run(() => client.makeScimToken())
    if (made !== null) setToken(made.token)
  }
  return (
    <>
      <Heading level={3}>{t('instance:directory')}</Heading>
      <P>{t('instance:directoryAbout')}</P>
      {scim === null ? (
        <Row>
          <Button
            busy={changes.busy}
            onClick={() => void make()}
            label={t('instance:connectDirectory')}
          />
        </Row>
      ) : (
        <>
          <Rows>
            <RowItem>
              <RowWords>
                <WebText style={text.cue}>{t('instance:directoryAddress')}</WebText>
                <Ledger style={styles.long}>{scimAddress(settings)}</Ledger>
              </RowWords>
              <Spacer />
              <Row gap={space[1]}>
                <Button
                  variant="quiet"
                  onClick={() => renewal.ask(true)}
                  label={t('instance:newToken')}
                />
                <Button
                  variant="quiet"
                  onClick={() => removal.ask(true)}
                  label={t('instance:disconnect')}
                />
              </Row>
            </RowItem>
          </Rows>
          <SamePerson claim={scim.claim} reload={reload} />
          <Groups groups={scim.groups} reload={reload} />
        </>
      )}
      <Failure>{changes.failure}</Failure>
      <Confirm
        {...renewal.props}
        title={t('instance:makeToken')}
        action={t('instance:makeToken')}
        question={t('instance:makeTokenAsk')}
      />
      <Confirm
        {...removal.props}
        title={t('instance:disconnectDirectory')}
        action={t('instance:disconnect')}
        question={t('instance:disconnectDirectoryAsk')}
      />
      <Dialog
        open={token !== null}
        onClose={() => setToken(null)}
        title={t('instance:directoryToken')}
        closeLabel={t('common:close')}
      >
        <View style={styles.window}>
          <P>{t('instance:copyToken')}</P>
          <Ledger style={styles.long}>{token}</Ledger>
          <Row gap={space[2]}>
            <Button
              onClick={() => void navigator.clipboard?.writeText(token ?? '')}
              label={t('instance:copy')}
            />
            <Button
              variant="primary"
              onClick={() => setToken(null)}
              label={t('instance:copiedIt')}
            />
          </Row>
        </View>
      </Dialog>
    </>
  )
}

const scimAddress = ({ signIn }: InstanceSection['settings']) =>
  `${new URL(signIn?.sso?.returnAddress ?? location.href).origin}/scim/v2`

/** How Wica knows that the SSO and the directory speak of the same person. */
function SamePerson(props: { readonly claim: string; readonly reload: () => Promise<void> }) {
  const t = useWords()
  const client = useWicaClient()
  const changes = useChanges(props.reload)
  const [claim, setClaim] = useState(props.claim)
  const fields = useFields()
  const save = async () => {
    if (changes.busy || claim.trim() === props.claim) return
    await changes.run(() => client.setScimClaim(claim.trim()), saidBy)
  }
  return (
    <Fold title={t('instance:cannotSignIn')} open={props.claim !== 'sub'}>
      <P>
        <Words of="instance:samePerson" parts={{ c: <Ledger /> }} />
      </P>
      <Form box={fields.box}>
        <TextInput
          label={t('instance:claim')}
          hint={t('instance:claimHint')}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={claim}
          onChange={(e) => setClaim(e.target.value)}
          {...submitOnEnter(() => void save())}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button busy={changes.busy} onClick={() => void save()} label={t('instance:saveClaim')} />
        </Row>
      </Form>
    </Fold>
  )
}

type Role = ScimGroupView['role']
const roles = () =>
  (Object.keys(ROLE_TITLES) as Role[]).map((value) => ({ value, label: ROLE_TITLES[value] }))

/** The role each group of the directory gives in an organization. */
function Groups(props: {
  readonly groups: readonly ScimGroupView[]
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const changes = useChanges(props.reload)
  const [group, setGroup] = useState('')
  const [organization, setOrganization] = useState('')
  const [role, setRole] = useState<Role>('member')
  const fields = useFields()
  const set = (groups: readonly ScimGroupView[], key = '') =>
    changes.run(() => client.setScimGroups(groups), saidBy, key)
  const add = async () => {
    if (changes.busy) return
    const whole = fields.check({
      group: group.trim() === '' ? t('instance:giveGroup') : null,
      organization: organization.trim() === '' ? t('instance:giveOrganization') : null,
    })
    if (!whole) return
    const added = { group: group.trim(), organization: organization.trim(), role }
    const done = await set([...props.groups.filter((it) => it.group !== added.group), added])
    if (done === null) return
    setGroup('')
    setOrganization('')
  }
  return (
    <Fold title={t('instance:groups')} open={props.groups.length > 0}>
      <P>{t('instance:groupsAbout')}</P>
      {props.groups.length === 0 ? null : (
        <Rows>
          {props.groups.map((it) => (
            <RowItem key={it.group}>
              <RowWords>
                <WebText style={text.cue}>{it.group}</WebText>
                <Help>
                  {t('instance:roleIn', {
                    role: ROLE_TITLES[it.role],
                    organization: it.organization,
                  })}
                </Help>
              </RowWords>
              <Spacer />
              <Button
                variant="quiet"
                busy={changes.on(it.group)}
                disabled={changes.busy}
                onClick={() =>
                  void set(
                    props.groups.filter((other) => other !== it),
                    it.group,
                  )
                }
                label={t('instance:remove')}
              />
            </RowItem>
          ))}
        </Rows>
      )}
      <Form box={fields.box}>
        <TextInput
          label={t('instance:group')}
          value={group}
          error={fields.wrong.group}
          onChange={(e) => {
            fields.mend('group')
            setGroup(e.target.value)
          }}
        />
        <TextInput
          label={t('instance:organization')}
          hint={t('instance:organizationHint')}
          autoCapitalize="none"
          value={organization}
          error={fields.wrong.organization}
          onChange={(e) => {
            fields.mend('organization')
            setOrganization(e.target.value)
          }}
          {...submitOnEnter(() => void add())}
        />
        <Choice label={t('instance:role')} options={roles()} value={role} onChange={setRole} />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button busy={changes.on('')} onClick={() => void add()} label={t('instance:addGroup')} />
        </Row>
      </Form>
    </Fold>
  )
}

const styles = StyleSheet.create({
  window: { gap: space[4], minWidth: 280, maxWidth: 560 },
  long: { wordBreak: 'break-all' } as never,
})
