# 0041. The interface's pages are files that Expo Router matches, and a room's address starts with its owner

Status: enforced, 2026-12-09, by `apps/web/test/navigation.test.ts`, `apps/web/test/title.test.ts`, `apps/web/test/browser/addresses.browser.ts`, the test "with the interface at another address, its pages are the pages of Wica a client names" in `packages/wica/test/auth/oauth-server.test.ts`, the test of WICA_INTERFACE_URL in `packages/wica/test/settings.test.ts` and the test "the instance's admins create organizations, whose creator becomes owner" in `packages/wica/test/guests-and-admin.test.ts`. It completes the section "Wica accepts its own pages as redirect addresses" of [ADR 0038](0038-command-line-signs-in-by-pasting-a-code.md) for an interface at another address than the server.

## Context

Until this record, the interface's router only worked in a browser, so the native application of Wica that is planned would have needed a second router. A router is the part of an interface that reads the browser's address, shows the page that address names, and changes the address when the person moves to another page. The interface's router was written by hand in `apps/web/src/navigation.ts`, where it read every address itself and kept the browser's history. Yet Wica's interface is built with Expo, the framework that builds a React Native application for the web and for phones ([ADR 0019](0019-tooling-like-the-sdk.md)).

The addresses of that router did not say where a room belongs. Every agent and every conversation has an owner, which is a person or an organization ([ADR 0004](0004-ownership-and-visibility.md)). The interface groups the rooms by owner into spaces, which are the person's own rooms and the rooms of each organization the person belongs to. Still, a Wicamarade's room was at `/a/<agent>` and a quick question at `/c/<conversation>`, whatever their owner.

Some first segments of an address already belong to pages or routes that are not rooms. Wica's server sends a browser to pages of the interface at fixed addresses, such as `/sign-in`, `/pair` and `/oauth/consent`. The server's own routes, such as `/api`, `/auth` and `/machines`, also share the interface's origin on every Wica but the official instance.

The interface does not live at the same address on every Wica. On the official instance, the interface lives under the path `/space` of `wica.app` and the server lives at `api.wica.app` ([ADR 0042](0042-official-instance-site-interface-and-server.md)), while every other Wica serves its interface at the root of its domain.

## Decision

### Expo Router matches the browser's address against the files of apps/web/src/app

Each page of the interface is a file of `apps/web/src/app`, which Expo Router matches against the browser's address. Expo Router is the router of Expo, under the MIT licence, and it builds the routes of an application from the names of its files. It takes over the two jobs of the router written by hand, which are moving between pages and keeping the browser's history. The same files will give the routes of the native application, because Expo Router also runs on phones.

The root layout of that folder reads the page that Expo Router matched as a `Route`, which is a value that names the page and its parameters, and the frame of the interface and the page share that value. The interface also writes every link from a `Route`, so a link and the page it leads to cannot disagree on an address.

### A room's address starts with the id of its owner

A room's address starts with the id of the person or of the organization that owns the room. A Wicamarade's room, or a Wichild's, is at `/<owner>/<agent>`, and a quick question at `/<owner>/c/<conversation>`. A new quick question starts at `/<owner>/new`, in the space of that owner. So the address tells the person which space the room belongs to, and every link to a room has the same shape, which a person can read as an owner followed by a room.

The earlier addresses `/a/<agent>`, `/c/<conversation>` and `/new` still lead to their page, so a link saved before this record keeps working. As soon as the interface knows the owner of the room, it replaces the earlier address in the browser with the room's new one. The interface does the same for a room shown at an address that names another owner than its own.

### No organization takes a first segment that Wica already uses

No organization can take as its id a first segment of an address that Wica already uses. One list in the client package, `fixedFirstSegments`, names these segments, which are those of the server's own routes, of the pages that keep fixed addresses, and of the earlier addresses. The pages that keep fixed addresses are Settings, the trash, the sign-in, the code to paste at `/sign-in/code`, the pairing of a machine, the consent of an application and the reset of a password. The interface's router reads an owner only from a segment outside that list, and Wica's server refuses to create an organization whose id is in it. A test also fails when a page of the interface starts with a segment the list does not hold.

The list holds only the segments that the interface and the server use, and no path of Wica's site. On the official instance, the site owns every path outside `/space`, so its paths never meet the id of an owner.

A person's id cannot take one of those segments either, because Wica gives every person a random UUID, except the one person of a Wica that runs for a single person, whose id is `local` ([ADR 0003](0003-wica-for-a-single-person.md)). An agent's id and a conversation's id are random UUIDs too, so none of them is `c` or `new`, which follow the owner in the addresses above.

### The browser tab names the page, and counts what waits

The browser tab's title names the page, then Wica, for example "Papers · Wica" in the room of the Wicamarade Papers, "Hall · Wica" in the hall and "Settings · Wica" in Settings. When something waits for the person, its count comes first, as in "(2) Hall · Wica", which is the count the rail shows beside Home. The title changes as soon as a room is renamed or something new waits, because it follows the same lists of rooms that the rest of the interface shows.

### One build setting moves the whole interface under a path

The web build of the interface reads the path the interface lives under, its base path, from the setting `WICA_BASE_PATH`, for example `/space` on the official instance. Expo Router adds that path to every address it moves to and takes it off every address it reads. The build also adds it to the addresses of the page's own files, such as its icons. Without the setting, the interface lives at the root, as on every Wica but the official instance.

### The server sends browsers to the interface at the address WICA_INTERFACE_URL gives

The server sends browsers to the interface's pages at the address that the setting `WICA_INTERFACE_URL` gives, which is the interface's origin followed by its base path, for example `https://wica.app/space`. Those pages are the hall after a sign-in, the sign-in page, the consent of an application, the approval of a machine's pairing, the Connectors after a Connector's sign-in, and the notifications after an address is confirmed. Without the setting, the server sends browsers to the root of its own origin, as before this record.

### A client may name as its redirect only a page under the interface's address

When `WICA_INTERFACE_URL` is set, a client of Wica's OAuth server may name a page of Wica as its redirect address only under the interface's address. ADR 0038 lets such a client name a page of Wica as its redirect address, even over plain HTTP, because the browser then lands on a page that Wica serves. Once the interface lives at another address, the server's own origin no longer serves those pages, so the server no longer accepts its own origin for such a redirect.

## Consequences

A person reads in the address which space a room belongs to, and a link to a room keeps the same shape wherever it is sent. The native application will also be able to reuse the pages of the web interface with their routes.

In return, the interface depends on Expo Router and the packages it requires, which are `expo-constants`, `expo-linking`, `react-native-safe-area-context`, `react-native-screens` and `@expo/log-box`, all under the MIT licence, at the versions of the Expo SDK that the interface uses.

A room's address changes when its owner changes, for example when a person gives a Wicamarade to an organization. An address saved before then still leads to the room, because the interface replaces an address that names another owner with the room's own.

An organization created before this record with an id from `fixedFirstSegments` keeps its id, but its rooms cannot be reached at their new addresses until it gets another id.

The command line does not yet find the page `/sign-in/code` of an interface that lives at another address than the server, as on the official instance. It still builds that page's address from the server's own address, so it needs to learn the interface's address from the server, which a later change has to give it.
