# 0081. People come in by one way at a time, and accounts belong to Wica

Status: enforced, 2026-12-27, by the conformance suite of the stores of the accounts on each database, by one conformance suite that both ways in pass, by tests of what a link, a password, a passkey and an SSO must refuse, by tests that move a server from one way to the other and try to reach someone else's account, by tests of the people an SSO or a directory cuts, by a test that brings the accounts of an earlier version over on each database, by tests of the commands that let someone in from the server, by a dependency rule that keeps the libraries of signing in inside the adapters, and by browser tests of the pages of signing in. No check of the repository holds a real SSO.

It replaces, in these records:

- [ADR 0016](0016-authentication.md), the section "Ways to sign in are adapters";
- [ADR 0030](0030-administration-and-directory-roles.md), the sections "OIDC claims give organizations and roles" and "SCIM decides when it manages a directory";
- [ADR 0036](0036-administrators-decide-who-creates-an-account.md), what the section "An administrator setting says who creates an account" says of the confirmation of an address and of the providers, and the section "A company's directory decides for its own people";
- [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), where the person gives the setup token, and the recovery command.

It adds to [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md) what always needs the administrator's agreement.

## Context

Wica could sign people in by many ways at once: its own accounts, held by a library with its own tables, four public providers, any OpenID Connect provider, and the LDAP and SAML directories of companies. Whoever hosted Wica set each with its own variables. Someone who came back had to remember which button they had pressed the first time, and pressing another one made them a second account.

Every company directory can be put behind an OpenID Connect provider, and the public providers are OpenID Connect providers too. So one such provider replaces them all.

A passkey is a key that a device keeps for one site, and that the person uses with the gesture that unlocks the device. It cannot be guessed, stolen from a server or given to a false site. Not every device has one, and a device is lost one day.

A provider that signs someone in says nothing when they leave the company. Their Wicamarades work alone, so they would go on without anyone.

Nobody hosted Wica yet when this was decided, so nothing had to be kept but the accounts of the people who tried it.

## Decision

### One way in at a time, chosen where Wica is started

Either Wica lets people in itself, which is the default, or one OpenID Connect provider does, called the SSO. The choice, the address of the SSO and the client Wica is there are variables ([ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md)), since nobody could come in to set them. A choice with which nobody can come in stops the start. So does a setting of the SSO given while Wica lets people in itself, because whoever gave it believes that the SSO guards this Wica.

Both ways are adapters of one port. The one not chosen is not loaded, its routes do not exist and its pages do not show. A Wica of one person has neither.

Wica treats every SSO alike and names none.

### The accounts are Wica's

A person has at most one email address, which belongs to nobody else and is always confirmed: Wica never keeps as theirs an address they only typed. The ways a person is known are apart from it. A person is known once by Wica itself, and once by each SSO, under the address of that SSO with the identifier it gives them. That identifier means nothing at another address.

### Wica lets people in with a passkey, a password or a link

The passkey is offered first, on a device where one was used. The password can be long, and is refused when it is short, common, or made of what others know of the person. The link goes to a confirmed address, serves once and soon ends. It is how someone comes in on a new device.

Opening a link uses nothing up until the person presses its button, because mail servers open links.

Someone who changes how they come in proves first that it is them, by having come in lately or with their password. The last way in cannot be removed. A new password signs the person out everywhere else.

### Nobody learns whether an address has an account

Wica answers the same, and in the same time, for an address with an account, without one, or without an invitation. The owner of the mailbox alone reads the difference, in the email. Wrong passwords are counted by address, whether it has an account or not, and each makes the next try wait longer. After too many, only another way in opens the account.

### Without email, a password keeps an address it does not confirm

Until an administrator sets how emails leave, a person makes an account with a password and types an address. Two people may type the same one, and each has their own account. An account made then keeps signing in with its password once emails leave. Its person is offered to confirm the address.

Meanwhile an administrator can make a link that lets one person in again, once.

### An address confirmed on both sides leads to the account

The first time an SSO signs someone in, the address it says it confirmed opens the account that confirmed the same address, unless that account is already known by this SSO. From then on the identifier alone opens it. The address the SSO confirms fills an empty one and never changes one. An address the SSO does not say it confirmed counts for nothing.

An SSO may be open to the whole world, so the rule of the administrators on who creates an account ([ADR 0036](0036-administrators-decide-who-creates-an-account.md)) holds for someone new who comes through it. Whom a directory created needs no invitation.

### Wica asks for the code of the first administrator at once

While nobody administers Wica, whoever comes in is asked at once for the code the server displayed, before anything else, and is then led to the settings of the instance. They may go on without it, and find it again in their profile.

### Whoever runs the server can always let someone in

A command on the server makes an account an administrator. Another one gives a link that lets one account in, once and soon, without any email, for whoever has no other way left. It also gives access back to someone who had lost it. They exist wherever Wica runs. With an SSO, Wica has no link to give, so the command says that people come in there, and what to change if the SSO is gone for good.

### The SSO says who still has access

Wica asks the SSO again, regularly, whether each person still has access. A no cuts the person at once: their sessions, their keys and their connected programs stop, their Wicamarades finish nothing and wake no more, and nothing is sent to their devices. Nothing is erased, and the person who comes back through the SSO finds everything again.

Only a clear no about the person cuts them. An SSO that does not answer, or that refuses Wica itself, cuts nobody. Some SSOs say no in words that may also be about Wica: such a no counts only when the SSO says yes of someone else at the same moment. When an SSO gives Wica nothing to ask with, a person comes in again each day, and loses access when they have not come back for a month.

### A directory may tell Wica sooner, and gives the roles

With an SSO, an administrator may let the company's directory tell Wica who arrives, who leaves and which groups they are in, through SCIM. It is set on the screen, with a token Wica makes and shows once. Whom the directory cut, the directory alone brings back.

A group gives its members the role an administrator chose for it in an organization, and the directory then decides who is a member there. What an SSO says of organizations or roles at a sign-in is not read, so that one source decides. Letting a directory say who has access, and which roles its groups give, always needs the administrator.

## Consequences

Whoever hosts Wica chooses once, and people see one page with one obvious thing to press.

A company whose directory speaks only LDAP or SAML puts an OpenID Connect provider in front of it. A Wica open to the public can no longer show the buttons of several providers.

Wica keeps its own code for passwords, links and sessions, which must follow the published guidance as it changes.

When an SSO gives the address of someone who left to someone else, before the first one came in through it, the second one reaches the first one's account. Whoever moves a Wica to an SSO checks that addresses are not given again.

Someone cut is cut within the time Wica leaves between two questions, and not at the instant they leave. A directory that speaks SCIM shortens it.

After a move to an SSO, the sessions, keys and programs already open go on until they end, for people the SSO does not know yet.
