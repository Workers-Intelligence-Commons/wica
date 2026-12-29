<img src="assets/icon.svg" width="64" height="64" alt="">

# wica

## Try the application

Wica has an application for computers. It keeps a Wica on the computer, or joins the computer to a Wica elsewhere, and stays near the clock. This command starts it from the sources, with everything it keeps in `.dev/`, beside a Wica you already use:

```sh
bun install
bun run dev
```

`bun run dev:reset` erases what it kept.

## Build the application

Each system builds its own installers, in `packaging/binaries`:

```sh
bun run --filter @workers-intelligence-commons/wica-web build
bun run --filter @workers-intelligence-commons/wica-desktop package
```

On Linux they are an AppImage, which runs from where it is, and a package for pacman. Making the
package needs `libcrypt.so.1`, which `libxcrypt-compat` gives on Arch Linux.

## Install the command line

The command line `wica` connects a computer without a screen, such as a server, to a Wica that runs elsewhere, and lets editors reach that Wica. It is one program that needs nothing else installed, for Linux and macOS on x64 and arm64, and for Windows on x64. This command builds the one of your system, in `packaging/binaries`:

```sh
bun apps/cli/scripts/build.ts --target host
```

To install it, copy it under the name `wica` into a folder of your `PATH`. For example, on Linux x64:

```sh
install -m 755 packaging/binaries/wica-linux-x64 ~/.local/bin/wica
```

Then `wica` opens the screens that connect the computer step by step, and `wica help` lists the commands for a script.
