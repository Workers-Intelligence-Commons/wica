# 0038. The command line signs in without a browser on its computer by pasting back a code that a page of Wica shows

Status: enforced, 2026-12-09, by the tests "wica login without a browser" in `apps/cli/test/remote.test.ts`, the test "a page of Wica itself is a redirect" in `packages/wica/test/auth/oauth-server.test.ts` and `apps/web/test/navigation.test.ts`, except what the page `/sign-in/code` shows, which the code follows and the Docker suite of `bun run e2e:docker` plays, but no check of `bun run ready` holds. It adds to the section "Wica is the OAuth 2.1 server of its own clients" of [ADR 0016](0016-authentication.md). [ADR 0041](0041-interface-addresses-and-router.md) completes its section "Wica accepts its own pages as redirect addresses" for an interface at another address than the server.

## Context

The command line signs in to a Wica server through the OAuth 2.1 authorization code flow that [ADR 0016](0016-authentication.md) gives every client of Wica. In that flow, the command line opens Wica in a browser, the person allows it there, and Wica sends the browser back to a redirect address with a one-time code. The command line then trades that code for its tokens. In ADR 0016, that redirect address is a local address of the command line's own computer, on `127.0.0.1` and a free port, where the command line listens for the code.

That local address only works when the browser runs on the same computer as the command line. A person who runs `wica login` on a server they reach over SSH, or on a computer without a display, opens the address in a browser on another computer. That browser's `127.0.0.1` is its own computer, so the code never reaches the command line.

## Decision

### The code lands on a page of Wica, and the person pastes it into the command line

When no browser of its computer can open, the command line receives its code on a page of Wica, and the person pastes the code into the command line. The command line keeps the authorization code flow of ADR 0016, but registers as a public client whose redirect address is the page `/sign-in/code` of the interface, on the Wica server it signs in to. It prints the address that asks Wica for the code, and the person opens it in a browser on any computer and allows the command line there. Wica then sends that browser to `/sign-in/code`, which shows the code with a button that copies it. The person pastes the code into the terminal, and the command line trades it for its tokens.

The code alone gives no tokens, because OAuth 2.1 has the flow use PKCE. PKCE, Proof Key for Code Exchange, is the part of OAuth 2.1 that ties a code to the client that asked for it. The client keeps a secret, the verifier, and sends a hash of it when it asks for a code, then the verifier itself when it trades the code for tokens. The verifier never leaves the computer of the command line, so a person who sees the code on the page, or copies it, still cannot sign in with it on another computer.

### Wica accepts its own pages as redirect addresses

Wica's OAuth server accepts as redirect address any address on Wica's own origin, as well as the addresses it accepted before. Such an address may use plain HTTP, as when the server is reached on a private network without TLS, because the browser then lands only on a page that Wica serves.

### The command line asks for a pasted code when told to, and by itself where no browser opens

`wica login --no-browser` always asks the person to paste a code. Without that option, the command line also asks for a pasted code when it runs in an SSH session, which it knows from the variables `SSH_CONNECTION` or `SSH_TTY`, and on Linux when neither `DISPLAY` nor `WAYLAND_DISPLAY` is set, which means that no display is there. It then says why, for example "No browser opens here (this is an SSH session): you will paste a code instead." Everywhere else, the command line keeps the local address of ADR 0016.

### The sign-in stops after 10 minutes

The command line waits 10 minutes for the code, because Wica keeps an authorization request for 10 minutes. After that, the command line stops and says what to do, which is to run `wica login` again, or `wica login --no-browser` to allow it from a browser on another computer.

## Consequences

A person signs the command line in on a server reached over SSH, or in a container, without forwarding a port to their own computer.

In return, the person copies a code from one window and pastes it into another, which takes one more step than the sign-in through the local address.

Any client that registers with Wica may now name a page of Wica as its redirect address. Such a client receives no code through it, because the code only lands on a page shown to the person.
