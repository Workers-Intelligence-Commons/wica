<img src="assets/icon.svg" width="64" height="64" alt="">

# wica

## Install the command line

The command line `wica` is a single program for each system, and it needs nothing else installed. It runs Wica on your computer, connects the computer to a server as a machine, and lets editors reach Wica. The systems are Linux and macOS on x64 and arm64, and Windows on x64.

You build the programs from this repository, because each one carries the web interface of Wica. So build the web interface first, then the programs:

```sh
bun install
bun run --filter @workers-intelligence-commons/wica-web build
bun run --filter @workers-intelligence-commons/wica-cli build
```

The build writes a program for each system to `packaging/binaries/wica-<system>`, such as `packaging/binaries/wica-linux-x64`, with `.exe` added on Windows.

To install a program, copy it under the name `wica` into a folder of your `PATH`. For example, on Linux x64:

```sh
install -m 755 packaging/binaries/wica-linux-x64 ~/.local/bin/wica
wica --version
```

Then `wica help` lists the commands, and `wica <command> --help` prints the help of one of them.
