// What `wica help` prints: the help of every command, then of each one.

const SETTINGS_FILE = `Wica reaches here only what ~/.config/wica/settings.json allows (or
$XDG_CONFIG_HOME/wica/settings.json), which wica folders changes for you. About a
request the file neither allows nor denies, wica machine asks on its terminal, and
your "always" answers are added to the file. With no terminal to ask on, as when it
started with the computer, it refuses.
Beside "folders", the file holds the "deniedFolders" never opened, the
"localServers" it runs and the "deniedLocalServers" it never does, the "programs"
whose tools it passes on to Wica, such as the editor of wica acp by the name it
gives, and the "deniedPrograms" whose tools it never does, the "destinations" it
sends HTTP requests to for Wica, and the actions it asks you to "confirm". No
agent reads or writes Wica's own files, whatever folders you open.
Commands and Local servers run only when "shell" names the account wica runs
under, and are refused otherwise, without asking. They then have all the rights of
that account, Wica's own files included.
For example:
  {"folders": ["~/projects"], "shell": "ada",
   "destinations": {"allow": ["api.example.com"]}, "confirm": ["write"]}`

export const help = {
  all: `Usage: wica [command] [options]

Connects this computer to a Wica, so that your Wicamarades work here.

  wica                    opens the screens that do all of this, step by step
  wica pair <address>     makes this computer one of the machines of a Wica
  wica machine            connects it, until you press Ctrl-C
  wica startup on|off     connects it each time the computer starts, or not
  wica folders            lists or changes the folders Wicamarades may open
  wica status             says how the connection stands
  wica login <address>    signs the command line in to a Wica, for editors
  wica acp                serves an editor through the Agent Client Protocol
  wica help [<command>]   prints this help, or the help of a command
  wica --version          prints the version

Each command takes -h or --help, which prints its help and runs nothing.

${SETTINGS_FILE}`,
  pair: `Usage: wica pair <address> [--name <name>] [--folder <path>]...
                 [--write-folder <path>]... [--startup] [--no-browser]

Makes this computer one of the machines of the Wica at <address>, so that its
Wicamarades work here. You approve the code it prints in that Wica, within
10 minutes. Then run wica machine to connect it, unless you gave --startup.

  --name <name>           its name in Wica; by default this computer's name
  --folder <path>         a folder Wicamarades may read; repeat it for others
  --write-folder <path>   a folder they may also change
  --startup               connects it now, and each time the computer starts
  --no-browser            prints the code and the address instead of opening the
                          browser

${SETTINGS_FILE}`,
  machine: `Usage: wica machine

Connects this computer to the Wica it is paired with, and keeps it connected until
you press Ctrl-C. Only one connection runs at a time. wica startup on keeps it
connected without a terminal.

${SETTINGS_FILE}`,
  status: `Usage: wica status [--json]

Says which Wica this computer is connected to, how the connection stands, whether
it starts with the computer and which folders are open. It exits with 0 when the
computer is connected, and with 1 otherwise.

  --json   prints it as JSON`,
  folders: `Usage: wica folders [add <path> [--write] | remove <path>]

Lists the folders Wicamarades may open on this computer, or changes them. A
running connection takes the change at once.

  --write   lets them change the folder too, not only read it`,
  startup: `Usage: wica startup [on | off]

Connects this computer now and each time it starts, or stops doing so. Without
on or off, it says which of the two holds.`,
  login: `Usage: wica login <address> [--no-browser]

Signs the command line in to the Wica at <address>, so that wica acp reaches it.
It opens Wica in the browser, where you allow the command line.

  --no-browser   for a computer without a browser, or over SSH: open the address
                 it prints in any browser, allow the command line, and paste
                 the code the page shows back here

Without an answer within 10 minutes, the sign-in stops.`,
  acp: `Usage: wica acp [--server <address>]

Serves the Agent Client Protocol to the editor that starts it, on standard input
and output. It uses the Wica at <address>, or without --server the one this
computer is paired with. Sign in to it first, with wica login.

  --server <address>   the address of a Wica, such as https://wica.example`,
} as const
