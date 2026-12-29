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
import { serverAddress } from '../server.ts'
import { space, text } from '../ui/theme.ts'
import { OutLink } from '../Link.tsx'
import { Menu } from '../ui/Menu.tsx'
import { WebText, WebView } from '../ui/web.ts'
import { shareWithCircle } from './circle.ts'
import { Confirm, Description, Fold, Loaded, Panel, useChanges, useConfirm } from './frame.tsx'
import { dateText } from './tree.ts'

export function Machines(props: { readonly account: AccountView }) {
  return (
    <Stack>
      <InTheApplication />
      <ThisComputer />
      <Paired account={props.account} />
      <Fold title="Advanced">
        <AtAnAddress />
        <Programs />
      </Fold>
    </Stack>
  )
}

/** The way to what only the application changes: what this computer opens, and how it starts. */
function InTheApplication() {
  const shown = application()
  if (shown === null) return null
  return (
    <>
      <Description>
        You are in Wica on this computer. Its own settings say what it lets your Wicamarades use,
        and whether it starts with the computer.
      </Description>
      <Row>
        <Button onClick={() => shown.showSettings()} label="Settings of this computer" />
      </Row>
    </>
  )
}

/** The computer a local Wica runs on: the folders and the terminal its person opens (ADR 0071). */
function ThisComputer() {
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
    if (!path.trim()) return changes.setFailure('Type the full path of the folder.')
    const done = await changes.run(() => client.openFolder(path.trim(), write))
    if (done === null) return
    setPath('')
    setWrite(false)
  }
  return (
    <>
      <Heading level={3}>This computer</Heading>
      <P>
        {offer.shell
          ? 'Wica runs on this computer. While the terminal is open, your Wicamarades can reach all that your account can.'
          : 'Wica runs on this computer. Your Wicamarades reach only the folders you open here.'}
      </P>
      {offer.folders.length === 0 ? (
        <Empty>No folder is open yet.</Empty>
      ) : (
        <Rows>
          {offer.folders.map((folder) => (
            <RowItem key={folder.path}>
              <Ledger>{folder.path}</Ledger>
              <Aside>{folder.write ? 'Read and change' : 'Read only'}</Aside>
              <Spacer />
              <Button
                variant="quiet"
                disabled={changes.busy}
                onClick={() => void changes.run(() => client.closeFolder(folder.path))}
                label="Close"
                aria-label={`Close ${folder.path}`}
              />
            </RowItem>
          ))}
        </Rows>
      )}
      <TextInput
        label="Folder"
        hint="Its full path, or one that starts with ~/ for your own folder."
        value={path}
        onChange={(e) => setPath(e.target.value)}
        {...submitOnEnter(() => void open())}
      />
      <Switch
        label="They can also change and delete its files"
        checked={write}
        onChange={(e) => setWrite(e.target.checked)}
      />
      <Row>
        <Button busy={changes.busy} onClick={() => void open()} label="Open this folder" />
      </Row>
      <Switch
        label="Your Wicamarades can use the terminal"
        hint={
          offer.account === null
            ? 'The system does not say which account Wica runs under, so the terminal stays closed.'
            : `They run any command as ${offer.account}, and can then do all that this account can.`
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
        title="Open the terminal"
        action="Open it"
        question={`Let your Wicamarades run any command on this computer as ${offer.account ?? ''}? They can then read, change or delete any file of this account, those of Wica included.`}
      />
      <Heading level={3}>All your computers</Heading>
    </>
  )
}

/** Where the program of Wica is, and how to install it. */
const INSTALL = 'https://github.com/Workers-Intelligence-Commons/wica#readme'

/** A line to run elsewhere, with the button that copies it. */
function CopyLine(props: { readonly text: string }) {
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
        label={copied === true ? 'Copied' : 'Copy the command'}
      />
      <WebView role="status">
        {copied === false ? <Aside>Select it and copy it yourself.</Aside> : null}
      </WebView>
    </Row>
  )
}

function Paired(props: { readonly account: AccountView }) {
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
    if (!code.trim()) return changes.setFailure('Type the code the computer shows.')
    setApproved(null)
    const done = await changes.run(
      () => client.approvePairing(code.trim()),
      (failure) =>
        failure._tag === 'UnknownPairing'
          ? 'No computer waits with this code. Check it and try again.'
          : failure._tag === 'PairingClosed'
            ? 'This pairing closed. Run the command on the computer again.'
            : null,
    )
    if (done === null) return
    setCode('')
    setApproved(`${done.machine.name} is paired.`)
  }
  // An empty section opens its one action: nothing is left to hunt for behind a fold.
  const none = machines.state === 'ready' && machines.value.machines.length === 0
  return (
    <>
      <Description>
        Your computers can work for your Wicamarades: open files, run a terminal, start programs.
      </Description>
      {/* Before the list, so that the one action never hides under many computers. */}
      <Fold key={none ? 'none' : 'some'} title="Pair a computer" open={none}>
        <P>
          1. The computer needs the program <Ledger>wica</Ledger>.{' '}
          <OutLink href={INSTALL} newTab>
            How to install it
          </OutLink>
        </P>
        <P>2. In a terminal of that computer, run this command:</P>
        <CopyLine text={`wica pair ${serverAddress()}`} />
        <P>3. Type here the code it shows.</P>
        <TextInput
          label="Code shown by the computer"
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
            label="Approve"
          />
        </Row>
      </Fold>
      <WebView role="status">{approved ? <Aside>{approved}</Aside> : null}</WebView>
      <Loaded resource={machines} label="Loading your machines">
        {({ machines: list }) =>
          list.length === 0 ? null : (
            <Rows>
              {list.map((machine) => (
                <RowItem key={machine.id}>
                  <WebText style={text.cue}>{machine.name}</WebText>
                  {machine.owner.id === props.account.id ? null : (
                    <Aside>From {machine.owner.name ?? 'someone else'}</Aside>
                  )}
                  <Badge status={machine.online ? 'admitted' : 'neutral'}>
                    {machine.online ? 'Online' : 'Offline'}
                  </Badge>
                  {!machine.online && machine.lastSeenAt ? (
                    <Aside>Last seen {dateText(machine.lastSeenAt)}</Aside>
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
                    label="Who can use it"
                  />
                  {machine.erase ? (
                    <Menu
                      label={`More for ${machine.name}`}
                      items={[
                        { label: 'Remove it', danger: true, onPress: () => remove.ask(machine) },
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
        title="Remove a computer"
        question={`Remove ${remove.asked?.name ?? ''}? It disconnects now and needs to be paired again to come back.`}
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
  const client = useWicaClient()
  const { machine } = props
  const [chosen, setChosen] = useState(visibilityKey(machine.visibility))
  const changes = useChanges()
  const options = [
    {
      value: 'private',
      label:
        machine.owner.id === props.account.id
          ? 'Only your Wicamarades'
          : `Only the Wicamarades of ${machine.owner.name ?? 'its owner'}`,
    },
    ...props.account.organizations.map((o) => ({
      value: `organization:${o.id}`,
      label: `Wicamarades of the members of ${o.name}`,
    })),
    { value: 'instance', label: 'Every Wicamarade on this Wica' },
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
    <Dialog open onClose={props.onClose} title="Who can use it" closeLabel="Cancel">
      <View style={styles.window}>
        <Choice
          label="Who can use it"
          labelHidden
          options={options}
          value={chosen}
          onChange={setChosen}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button variant="primary" busy={changes.busy} onClick={() => void save()} label="Save" />
        </Row>
      </View>
    </Dialog>
  )
}

function AtAnAddress() {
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
    if (name.trim() === '') return changes.setFailure('Give the machine a short name.')
    if (!/^https?:\/\/./u.test(url.trim()))
      return changes.setFailure('Use an address that starts with http:// or https://.')
    const done = await changes.run(
      () => client.addMachineEndpoint({ name: name.trim(), url: url.trim() }),
      (failure) =>
        failure._tag === 'InvalidRequest'
          ? 'Wica cannot reach that address.'
          : failure._tag === 'NotOffered'
            ? 'This Wica does not reach machines at an address.'
            : null,
    )
    if (done === null) return
    setName('')
    setUrl('')
  }
  return (
    <>
      <Heading level={3}>Machines at an address</Heading>
      <P>A machine that Wica reaches at its address, such as one that runs in the cloud.</P>
      <Loaded resource={endpoints} label="Loading your machines at an address">
        {({ endpoints: list }) =>
          list.length === 0 ? (
            <Empty>No machine at an address.</Empty>
          ) : (
            <Rows>
              {list.map((endpoint) => (
                <RowItem key={endpoint.id}>
                  <WebText style={text.cue}>{endpoint.name}</WebText>
                  <Ledger>{endpoint.url}</Ledger>
                  <Badge status={endpoint.online ? 'admitted' : 'neutral'}>
                    {endpoint.online ? 'Online' : 'Offline'}
                  </Badge>
                  <Spacer />
                  <Button variant="quiet" onClick={() => remove.ask(endpoint)} label="Remove" />
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Loaded>
      <Panel label="Add a machine at an address">
        <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <TextInput
          label="Address"
          type="url"
          hint="Starting with http:// or https://."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          {...submitOnEnter(() => void add())}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button busy={changes.busy} onClick={() => void add()} label="Add" />
        </Row>
      </Panel>
      <Confirm
        {...remove.props}
        title="Remove a machine"
        question={`Remove ${remove.asked?.name ?? ''}? Your Wicamarades can no longer use it.`}
      />
    </>
  )
}

function Programs() {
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
      <Heading level={3}>Programs your machines start</Heading>
      <P>
        Programs your computers start to give your Wicamarades more tools, such as a local server
        for a database.
      </P>
      <Loaded resource={programs} label="Loading your programs">
        {({ localServers }) =>
          localServers.length === 0 ? (
            <Empty>No program yet.</Empty>
          ) : (
            <Rows>
              {localServers.map((server) => (
                <RowItem key={server.name}>
                  <WebText style={text.cue}>{server.name}</WebText>
                  <Ledger>{[server.command, ...server.args].join(' ')}</Ledger>
                  <Spacer />
                  <Button variant="quiet" onClick={() => remove.ask(server.name)} label="Remove" />
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Loaded>
      <Panel label="Add a program">
        <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <TextInput
          label="Command"
          hint="The program to run, such as npx."
          value={command}
          onChange={(e) => setCommand(e.target.value)}
        />
        <TextArea
          label="Arguments"
          hint="One per line."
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
            label="Add"
          />
        </Row>
      </Panel>
      <Confirm
        {...remove.props}
        title="Remove a program"
        question={`Remove ${remove.asked ?? ''}? Your machines stop starting it.`}
      />
    </>
  )
}

const styles = StyleSheet.create({
  window: { gap: space[4], minWidth: 280 },
})
