// The person's machines (ADR 0012): the computers they pair, which run tools for their agents,
// the machines Wica reaches at an address, and the programs their machines start.

import type {
  AccountView,
  MachineView,
  VisibilityView,
} from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  Badge,
  Button,
  Dialog,
  Switch,
  TextArea,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useWords } from '../language/i18n.ts'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Heading,
  Ledger,
  P,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { application } from '../application.ts'
import { Words } from '../language/Words.tsx'
import { serverAddress } from '../server.ts'
import { space, text } from '../ui/theme.ts'
import { OutLink } from '../Link.tsx'
import { Menu } from '../ui/Menu.tsx'
import { WebText, WebView } from '../ui/web.ts'
import { shareWithCircle } from './circle.ts'
import { Confirm, Description, Fold, Loaded, Panel, useChanges, useConfirm } from './frame.tsx'
import { dateText } from './tree.ts'

export function Machines(props: { readonly account: AccountView }) {
  const t = useWords()
  return (
    <Stack>
      <InTheApplication />
      <ThisComputer />
      <Paired account={props.account} />
      <Fold title={t('settings:advanced')}>
        <AtAnAddress />
        <Programs />
      </Fold>
    </Stack>
  )
}

/** The way to what only the application changes: what this computer opens, and how it starts. */
function InTheApplication() {
  const t = useWords()
  const shown = application()
  if (shown === null) return null
  return (
    <>
      <Description>{t('machines:inApplication')}</Description>
      <Row>
        <Button onClick={() => shown.showSettings()} label={t('machines:computerSettings')} />
      </Row>
    </>
  )
}

/** The computer a local Wica runs on: the folders and the terminal its person opens (ADR 0071). */
function ThisComputer() {
  const t = useWords()
  const client = useWicaClient()
  const machines = useResource((c) => c.machines())
  const changes = useChanges(machines.reload)
  const terminal = useConfirm((opened: true) => client.setTerminal(opened), machines.reload)
  const [path, setPath] = useState('')
  const [write, setWrite] = useState(false)
  const offer = machines.state === 'ready' ? machines.value.thisComputer : undefined
  if (!offer) return null
  const open = async () => {
    if (changes.busy) return
    if (!path.trim()) return changes.setFailure(t('machines:pathMissing'))
    const done = await changes.run(() => client.openFolder(path.trim(), write))
    if (done === null) return
    setPath('')
    setWrite(false)
  }
  return (
    <>
      <Heading level={3}>{t('machines:thisComputer')}</Heading>
      <P>{offer.shell ? t('machines:terminalOpen') : t('machines:foldersOnly')}</P>
      {offer.folders.length === 0 ? (
        <Empty>{t('machines:noFolder')}</Empty>
      ) : (
        <Rows>
          {offer.folders.map((folder) => (
            <RowItem key={folder.path}>
              <Ledger>{folder.path}</Ledger>
              <Aside>{folder.write ? t('machines:readChange') : t('machines:readOnly')}</Aside>
              <Spacer />
              <Button
                variant="quiet"
                disabled={changes.busy}
                onClick={() => void changes.run(() => client.closeFolder(folder.path))}
                label={t('common:close')}
                aria-label={t('machines:closeNamed', { path: folder.path })}
              />
            </RowItem>
          ))}
        </Rows>
      )}
      <TextInput
        label={t('machines:folder')}
        hint={t('machines:folderHint')}
        value={path}
        onChange={(e) => setPath(e.target.value)}
        {...submitOnEnter(() => void open())}
      />
      <Switch
        label={t('machines:canChange')}
        checked={write}
        onChange={(e) => setWrite(e.target.checked)}
      />
      <Row>
        <Button busy={changes.busy} onClick={() => void open()} label={t('machines:openFolder')} />
      </Row>
      <Switch
        label={t('machines:terminal')}
        hint={
          offer.account === null
            ? t('machines:terminalNoAccount')
            : t('machines:terminalAs', { account: offer.account })
        }
        checked={offer.shell}
        disabled={changes.busy || (offer.account === null && !offer.shell)}
        onChange={(e) =>
          e.target.checked ? terminal.ask(true) : void changes.run(() => client.setTerminal(false))
        }
      />
      <Failure>{changes.failure}</Failure>
      <Confirm
        {...terminal.props}
        title={t('machines:openTerminal')}
        action={t('machines:openIt')}
        question={t('machines:openTerminalAsk', { account: offer.account ?? '' })}
      />
      <Heading level={3}>{t('machines:allComputers')}</Heading>
    </>
  )
}

/** Where the program of Wica is, and how to install it. */
const INSTALL = 'https://github.com/Workers-Intelligence-Commons/wica#readme'

/** A line to run elsewhere, with the button that copies it. */
function CopyLine(props: { readonly text: string }) {
  const t = useWords()
  const [copied, setCopied] = useState<boolean | null>(null)
  return (
    <Row>
      <Ledger>{props.text}</Ledger>
      <Button
        variant="ink"
        onClick={() =>
          void Promise.resolve(navigator.clipboard?.writeText(props.text))
            .then(() => setCopied(navigator.clipboard !== undefined))
            .catch(() => setCopied(false))
        }
        label={copied === true ? t('settings:copied') : t('machines:copyCommand')}
      />
      <WebView role="status">
        {copied === false ? <Aside>{t('machines:copyYourself')}</Aside> : null}
      </WebView>
    </Row>
  )
}

function Paired(props: { readonly account: AccountView }) {
  const t = useWords()
  const client = useWicaClient()
  const machines = useResource((c) => c.machines())
  const remove = useConfirm(
    (machine: MachineView) => client.removeMachine(machine.id),
    machines.reload,
  )
  const [sharing, setSharing] = useState<MachineView | null>(null)
  const [code, setCode] = useState('')
  const [approved, setApproved] = useState<string | null>(null)
  const changes = useChanges(machines.reload)
  const approve = async () => {
    if (changes.busy) return
    if (!code.trim()) return changes.setFailure(t('machines:codeMissing'))
    setApproved(null)
    const done = await changes.run(
      () => client.approvePairing(code.trim()),
      (failure) =>
        failure._tag === 'UnknownPairing'
          ? t('machines:codeUnknown')
          : failure._tag === 'PairingClosed'
            ? t('machines:pairingClosed')
            : null,
    )
    if (done === null) return
    setCode('')
    setApproved(t('machines:paired', { name: done.machine.name }))
  }
  // An empty section opens its one action: nothing is left to hunt for behind a fold.
  const none = machines.state === 'ready' && machines.value.machines.length === 0
  return (
    <>
      <Description>{t('machines:explained')}</Description>
      {/* Before the list, so that the one action never hides under many computers. */}
      <Fold key={none ? 'none' : 'some'} title={t('machines:pair')} open={none}>
        <P>
          <Words
            of="machines:stepProgram"
            parts={{ c: <Ledger />, a: <OutLink href={INSTALL} newTab /> }}
          />
        </P>
        <P>{t('machines:stepCommand')}</P>
        {/* no translation: this is a command. */}
        <CopyLine text={`wica pair ${serverAddress()}`} />
        <P>{t('machines:stepCode')}</P>
        <TextInput
          label={t('machines:code')}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          {...submitOnEnter(() => void approve())}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={changes.busy}
            onClick={() => void approve()}
            label={t('machines:approve')}
          />
        </Row>
      </Fold>
      <WebView role="status">{approved ? <Aside>{approved}</Aside> : null}</WebView>
      <Loaded resource={machines} label={t('machines:loading')}>
        {({ machines: list }) =>
          list.length === 0 ? null : (
            <Rows>
              {list.map((machine) => (
                <RowItem key={machine.id}>
                  <WebText style={text.cue}>{machine.name}</WebText>
                  {machine.owner.id === props.account.id ? null : (
                    <Aside>
                      {machine.owner.name === null
                        ? t('machines:fromSomeone')
                        : t('machines:from', { name: machine.owner.name })}
                    </Aside>
                  )}
                  <Badge status={machine.online ? 'admitted' : 'neutral'}>
                    {machine.online ? t('machines:online') : t('machines:offline')}
                  </Badge>
                  {!machine.online && machine.lastSeenAt ? (
                    <Aside>{t('machines:lastSeen', { date: dateText(machine.lastSeenAt) })}</Aside>
                  ) : null}
                  {machine.description ? (
                    <Aside>
                      {machine.description.os} {machine.description.arch}
                    </Aside>
                  ) : null}
                  <Spacer />
                  <Button
                    variant="quiet"
                    onClick={() => setSharing(machine)}
                    label={t('settings:whoCanUse')}
                  />
                  {machine.erase ? (
                    <Menu
                      label={t('machines:more', { name: machine.name })}
                      items={[
                        {
                          label: t('machines:removeIt'),
                          danger: true,
                          onPress: () => remove.ask(machine),
                        },
                      ]}
                    />
                  ) : null}
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Loaded>
      <Confirm
        {...remove.props}
        title={t('machines:removeComputer')}
        question={t('machines:removeComputerAsk', { name: remove.asked?.name ?? '' })}
      />
      {sharing ? (
        <Sharing
          machine={sharing}
          account={props.account}
          onClose={() => setSharing(null)}
          onDone={async () => {
            setSharing(null)
            await machines.reload()
          }}
        />
      ) : null}
    </>
  )
}

const visibilityKey = (visibility: VisibilityView) =>
  visibility.level === 'organization'
    ? `organization:${visibility.organizationId}`
    : visibility.level

/** Whose agents may use a machine: the person's, an organization's members', or every agent's. */
function Sharing(props: {
  readonly machine: MachineView
  readonly account: AccountView
  readonly onClose: () => void
  readonly onDone: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const { machine } = props
  const [chosen, setChosen] = useState(visibilityKey(machine.visibility))
  const changes = useChanges()
  const options = [
    {
      value: 'private',
      label:
        machine.owner.id === props.account.id
          ? t('machines:onlyYours')
          : machine.owner.name === null
            ? t('machines:onlyOwner')
            : t('machines:onlyOf', { name: machine.owner.name }),
    },
    ...props.account.organizations.map((o) => ({
      value: `organization:${o.id}`,
      label: t('machines:ofMembers', { name: o.name }),
    })),
    { value: 'instance', label: t('machines:everyMate') },
  ]
  const save = async () => {
    const visibility: VisibilityView = chosen.startsWith('organization:')
      ? { level: 'organization', organizationId: chosen.slice('organization:'.length) }
      : { level: chosen === 'instance' ? 'instance' : 'private' }
    const done = await changes.run(() =>
      shareWithCircle(client, 'machine', props.machine.id, visibility),
    )
    if (done !== null) await props.onDone()
  }
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={t('settings:whoCanUse')}
      closeLabel={t('common:cancel')}
    >
      <View style={styles.window}>
        <Choice
          label={t('settings:whoCanUse')}
          labelHidden
          options={options}
          value={chosen}
          onChange={setChosen}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={changes.busy}
            onClick={() => void save()}
            label={t('settings:save')}
          />
        </Row>
      </View>
    </Dialog>
  )
}

function AtAnAddress() {
  const t = useWords()
  const client = useWicaClient()
  const endpoints = useResource((c) => c.machineEndpoints())
  const remove = useConfirm(
    (endpoint: { id: string; name: string }) => client.removeMachineEndpoint(endpoint.id),
    endpoints.reload,
  )
  const changes = useChanges(endpoints.reload)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const add = async () => {
    if (changes.busy) return
    if (name.trim() === '') return changes.setFailure(t('machines:nameMissing'))
    if (!/^https?:\/\/./u.test(url.trim())) return changes.setFailure(t('machines:addressWrong'))
    const done = await changes.run(
      () => client.addMachineEndpoint({ name: name.trim(), url: url.trim() }),
      (failure) =>
        failure._tag === 'InvalidRequest'
          ? t('machines:addressUnreached')
          : failure._tag === 'NotOffered'
            ? t('machines:addressNotOffered')
            : null,
    )
    if (done === null) return
    setName('')
    setUrl('')
  }
  return (
    <>
      <Heading level={3}>{t('machines:atAddress')}</Heading>
      <P>{t('machines:atAddressWhat')}</P>
      <Loaded resource={endpoints} label={t('machines:atAddressLoading')}>
        {({ endpoints: list }) =>
          list.length === 0 ? (
            <Empty>{t('machines:noneAtAddress')}</Empty>
          ) : (
            <Rows>
              {list.map((endpoint) => (
                <RowItem key={endpoint.id}>
                  <WebText style={text.cue}>{endpoint.name}</WebText>
                  <Ledger>{endpoint.url}</Ledger>
                  <Badge status={endpoint.online ? 'admitted' : 'neutral'}>
                    {endpoint.online ? t('machines:online') : t('machines:offline')}
                  </Badge>
                  <Spacer />
                  <Button
                    variant="quiet"
                    onClick={() => remove.ask(endpoint)}
                    label={t('settings:remove')}
                  />
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Loaded>
      <Panel label={t('machines:addAtAddress')}>
        <TextInput
          label={t('settings:name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextInput
          label={t('machines:address')}
          type="url"
          hint={t('machines:addressHint')}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          {...submitOnEnter(() => void add())}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button busy={changes.busy} onClick={() => void add()} label={t('settings:add')} />
        </Row>
      </Panel>
      <Confirm
        {...remove.props}
        title={t('machines:removeMachine')}
        question={t('machines:removeMachineAsk', { name: remove.asked?.name ?? '' })}
      />
    </>
  )
}

function Programs() {
  const t = useWords()
  const client = useWicaClient()
  const programs = useResource((c) => c.localServers())
  const remove = useConfirm((name: string) => client.removeLocalServer(name), programs.reload)
  const changes = useChanges(programs.reload)
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  const [args, setArgs] = useState('')
  const add = async () => {
    if (changes.busy || !name.trim() || !command.trim()) return
    const done = await changes.run(() =>
      client.setLocalServer({
        name: name.trim(),
        command: command.trim(),
        args: args
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line !== ''),
      }),
    )
    if (done === null) return
    setName('')
    setCommand('')
    setArgs('')
  }
  return (
    <>
      <Heading level={3}>{t('machines:programs')}</Heading>
      <P>{t('machines:programsWhat')}</P>
      <Loaded resource={programs} label={t('machines:programsLoading')}>
        {({ localServers }) =>
          localServers.length === 0 ? (
            <Empty>{t('machines:noProgram')}</Empty>
          ) : (
            <Rows>
              {localServers.map((server) => (
                <RowItem key={server.name}>
                  <WebText style={text.cue}>{server.name}</WebText>
                  <Ledger>{[server.command, ...server.args].join(' ')}</Ledger>
                  <Spacer />
                  <Button
                    variant="quiet"
                    onClick={() => remove.ask(server.name)}
                    label={t('settings:remove')}
                  />
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Loaded>
      <Panel label={t('machines:addProgram')}>
        <TextInput
          label={t('settings:name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextInput
          label={t('machines:command')}
          hint={t('machines:commandHint')}
          value={command}
          onChange={(e) => setCommand(e.target.value)}
        />
        <TextArea
          label={t('machines:arguments')}
          hint={t('machines:argumentsHint')}
          rows={3}
          value={args}
          onChange={(e) => setArgs(e.target.value)}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button
            busy={changes.busy}
            disabled={!name.trim() || !command.trim()}
            onClick={() => void add()}
            label={t('settings:add')}
          />
        </Row>
      </Panel>
      <Confirm
        {...remove.props}
        title={t('machines:removeProgram')}
        question={t('machines:removeProgramAsk', { name: remove.asked ?? '' })}
      />
    </>
  )
}

const styles = StyleSheet.create({
  window: { gap: space[4], minWidth: 280 },
})
