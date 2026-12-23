// The computer a local Wica runs on, as services (ADR 0071): its person opens folders and the shell
// to their agents from the page. Only the command that starts a local Wica gives this computer, so
// these services do not exist on any other server, whatever its settings say. An agent only
// proposes them, as every change of permission (ADR 0056).

import {
  type Input,
  NOTHING,
  object,
  quoted,
  Refusal,
  type Service,
  text,
} from '../services/port.ts'

/** What the computer offers the agents of its person. */
export type ComputerOffer = {
  /** The account commands run under; `null` when the system does not name it. */
  readonly account: string | null
  readonly shell: boolean
  readonly folders: readonly { readonly path: string; readonly write: boolean }[]
}

export type ComputerFailure = {
  readonly _tag: string
  readonly real?: string
  readonly near?: string | null
}
type Done<A> = Promise<
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly failure: ComputerFailure }
>

/** The computer this Wica runs on. Each part answers `null` while its machine does not run. */
export type ThisComputer = {
  /** The identifier of its machine. */
  readonly machine: () => string | null
  readonly view: () => ComputerOffer | null
  /** The real path of a folder that can open, or why it cannot. */
  readonly folder: (path: string) => Done<string> | null
  readonly openFolder: (path: string, write: boolean) => Done<void> | null
  readonly closeFolder: (path: string) => Done<void> | null
  readonly setShell: (open: boolean) => Done<void> | null
}

const notRunning = () =>
  new Refusal('NotOffered', 'This computer is not connected to Wica as a machine now.')

function refusal(failure: ComputerFailure): Refusal {
  switch (failure._tag) {
    case 'NotAFolder':
      return new Refusal(
        'InvalidRequest',
        failure.near
          ? `No folder is there. The one with almost this name is ${failure.near}. If it is likely the one meant, propose that one at once: the person reads its path and accepts or refuses.`
          : 'No folder of this computer has this full path. Ask the person for its exact name and where it is.',
      )
    case 'LinkedFolder':
      return new Refusal(
        'InvalidRequest',
        `This path goes through a link. The folder itself is ${failure.real ?? 'elsewhere'}.`,
      )
    case 'DeniedFolder':
      return new Refusal('Forbidden', 'The settings of this computer never open this folder.')
    case 'AccountUnknown':
      return new Refusal('NotOffered', 'The system does not say which account Wica runs under.')
    default:
      return new Refusal(
        'StorageUnavailable',
        'The settings of this computer could not be changed.',
      )
  }
}

const did = async (done: Done<void> | null) => {
  if (done === null) return notRunning()
  const result = await done
  return result.ok ? null : refusal(result.failure)
}

/** The tools of a machine that need its shell. */
const SHELL_TOOLS: readonly string[] = ['machines__run_command', 'machines__start_process']

/**
 * Why this computer would refuse `call` whatever the person answered, so that nobody is asked to
 * agree to a command that cannot run; `null` when it may run, or is for another machine.
 */
export async function closedTerminal(
  computer: ThisComputer,
  call: { readonly tool: string; readonly input: unknown },
  /** The name of the machine of this identifier. */
  nameOf: (id: string) => Promise<string | null>,
): Promise<string | null> {
  if (!SHELL_TOOLS.includes(call.tool) || computer.view()?.shell !== false) return null
  const id = computer.machine()
  const asked = (call.input as { readonly machine?: unknown } | null)?.machine
  if (id === null || (asked !== id && asked !== (await nameOf(id)))) return null
  return 'The terminal of this computer is closed to agents, so no command runs there. Work without it; if the person asked for something only a command can do, propose open_terminal to them with propose_change.'
}

const PATH = text(
  'The path of the folder, such as /home/ada/projects, or ~/projects from the own folder of the person.',
)

export function thisComputerServices(computer: ThisComputer): readonly Service[] {
  /** The path a folder is shown and opened by, or why it cannot open. */
  const named = async (input: Input): Promise<string | Refusal> => {
    if (typeof input.path !== 'string') return new Refusal('InvalidRequest')
    const asked = computer.folder(input.path)
    if (asked === null) return notRunning()
    const found = await asked
    return found.ok ? found.value : refusal(found.failure)
  }
  return [
    {
      name: 'open_folder',
      kind: 'permission',
      right: 'machine.manage',
      description:
        "Open a folder of the computer Wica runs on to the person's agents, who then read the files in it, and write them too with `write`.",
      input: object(
        {
          path: PATH,
          write: { type: 'boolean', description: 'Also change its files; false when left out.' },
        },
        ['path'],
      ),
      says: async (_call, input) => {
        const path = await named(input)
        if (path instanceof Refusal) return path
        return input.write === true
          ? `Let your Wicamarades read, change and delete everything in the folder ${quoted(path)}.`
          : `Let your Wicamarades read everything in the folder ${quoted(path)}, without changing it.`
      },
      run: async (_call, input) => {
        const path = await named(input)
        return path instanceof Refusal ? path : did(computer.openFolder(path, input.write === true))
      },
    },
    {
      name: 'close_folder',
      kind: 'permission',
      right: 'machine.manage',
      description:
        "Close a folder of the computer Wica runs on, which the person's agents no longer reach with their file tools.",
      input: object({ path: PATH }, ['path']),
      says: async (_call, { path }) =>
        typeof path === 'string'
          ? `Close the folder ${quoted(path)} to your Wicamarades.`
          : new Refusal('InvalidRequest'),
      run: async (_call, { path }) =>
        typeof path === 'string' ? did(computer.closeFolder(path)) : new Refusal('InvalidRequest'),
    },
    {
      name: 'open_terminal',
      kind: 'permission',
      right: 'machine.manage',
      description:
        "Let the person's agents run any command on the computer Wica runs on, with all the rights of the account Wica runs under.",
      input: NOTHING,
      says: async () => {
        const offer = computer.view()
        if (offer === null) return notRunning()
        if (offer.account === null) return refusal({ _tag: 'AccountUnknown' })
        return `Let your Wicamarades run any command on this computer, as ${quoted(offer.account)}. They can then do all that this account can: read, change or delete any of its files, those of Wica included.`
      },
      run: async () => did(computer.setShell(true)),
    },
    {
      name: 'close_terminal',
      kind: 'permission',
      right: 'machine.manage',
      description: "Stop the person's agents from running commands on the computer Wica runs on.",
      input: NOTHING,
      says: async () => 'Stop your Wicamarades from running commands on this computer.',
      run: async () => did(computer.setShell(false)),
    },
  ]
}
