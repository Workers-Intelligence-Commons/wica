# 0081. People come in by one way at a time, and accounts belong to Wica

Status: enforced, 2026-12-27, by the conformance suite of the stores of the accounts on each database, by one conformance suite that both ways in pass, by tests of what a link, a password, a passkey and an SSO must refuse, by tests of what a stranger learns and of how much they may try, by tests of what else has access to an account and of how a person ends it, by tests that make an access at every moment around the end of the one it comes from, by tests that move a server from one way to the other and try to reach someone else's account, by tests of the people an SSO or a directory cuts, by tests of an SSO that is badly set and of the link that ties an account to it, by a test that brings the accounts of an earlier version over on each database, by tests of the commands that let someone in from the server, by a dependency rule that keeps the libraries of signing in inside the adapters, and by browser tests of the pages of signing in. No check of the repository holds a real SSO. What it says always needs the administrator is replaced by [ADR 0084](0084-a-person-answers-no-ask-or-yolo-and-only-a-person-widens-it.md): it follows the answers a person gives.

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

A passkey alone lets someone in, so it must check who holds the device, by the gesture or the code that unlocks it. One that does not is not saved. A passkey saved before this rule, which nobody asked that of, still lets its person in until it checks once, and is held to it from then on.

Someone who changes how they come in proves first that it is them, by having come in lately or with their password. The last way in cannot be removed, even when two are removed at the same instant. A new password signs the person out everywhere else.

### A person sees what else has access to their account, and ends it at once

A new password does not stop what a thief made while they were in: a key, a passkey, a connected program, a place where notifications go. When a person changes or removes their password, and whenever they ask, Wica shows everything that has access besides the browser they are in, and ends all of it in one press. That browser stays, with the passkey it was opened with. When nothing but passkeys lets the person in, those stay, and Wica says so.

What gives an access from another one, such as a browser that makes a key or a program that renews its token, may be at work at the very moment of the end. So every access is made in one step with the check that what it is made from still holds, and every end is one step too, whoever decides it: the person, a new password, an SSO, a directory, or the removal of the account. One of the two is always wholly before the other. Once the end is done, nothing made from what ended works. What an ended access had open, such as a stream, closes at once. Where notifications go is kept apart from the accounts, so no step covers both: a place is added first and checked after, and an end removes the places last.

### Nobody learns whether an address has an account

Wica answers the same, and in the same time, for an address with an account, without one, or without an invitation. The owner of the mailbox alone reads the difference, in the email.

### What a stranger tries is counted by where they are, and a stranger locks nobody out

Passwords tried and emails asked for are counted before anything is checked, right ones too, under the address typed and under the network address they come from. No sign-in gives turns back: whoever enters their own account would otherwise go on trying someone else's. The turns come back with time. Those of one place, those of one address from everywhere, and the emails strangers have the whole server send, each have a limit.

Published guidance has an account refuse its password after a number of wrong ones, until its person does something. Wica leaves that rule: a stranger could then lock out whom they want. It slows the tries down instead, and asks for a long password, which such a rate cannot find.

What everyone together may try at one address depends on the length of what is typed. A password from before the rule may be short, so few short ones are tried. One as long as the rule asks is not found at a far higher pace, so far more long ones are tried before one is refused: a few places alone can then not refuse the right one for ever. The limit follows what is typed and never what the account has, so it tells nobody which kind that is.

A person is never locked out by what strangers do. A browser where they came in before has turns of its own, and so do a passkey and a link an administrator gives them. Where a password is refused because too many were tried or wait, the page offers the link by email and the passkey in one press, the same whether the address has an account or not. Someone who has an account and no link that still works always gets one when they ask, whatever strangers asked for before. An address gets only a few emails a day: past them, one leaves when no link works any more, and that link works for a day, so that its person has one and strangers cannot fill their mailbox.

A part of the emails that strangers can have the server send is kept for places that asked for few, so that a few places cannot keep everyone new out. When none is left, an administrator is told, on every page. The page where people ask for a link says to everyone that many people are asking, from the number of links asked for whatever their address, because the number of those that left would say which addresses have an account. Emails leave a few at a time, those for people Wica knows first, because a server of emails refuses whoever opens many connections at once, and would refuse theirs too.

One line may have hundreds of places in IPv6, and would then use up alone what everyone may try at one address. So the passwords tried at an address are also counted for the whole block such a line is in.

Many people may share one network address, such as a school, so the limit of a place is wide and its known browsers do not count in it. Checking a password costs the server on purpose, so only a few are checked at once, few wait, and no place fills the line. When the line is full, one of those who wait goes out at random for each that comes, because always refusing the last would let whoever holds the line keep everyone else out. People Wica knows and the others are served in turn, so a crowd of strangers makes nobody it knows wait long.

The network address is the one of the connection. One written in a header counts only where Wica knows that its platform, or the proxy that comes with it, writes that header. An address that many visitors may share without Wica knowing it, such as the one of a private network, or the gateway behind which a container engine hides them, counts as no address, even when the proxy that comes with Wica wrote it. Wica then counts by address typed and for the whole server, tells nobody apart by place, and says so to an administrator who comes that way. A network address and an address typed are kept only as marks made with a secret of the server, for the time of the count.

Behind another proxy, an administrator says on the screen in which header it writes who the visitor is, and how many proxies write there. Wica reads that header from its end, because a visitor may write its beginning, and believes it only from a private network or from the addresses given for the proxy, which cannot be every address. It shows the administrator the address it would see for them, and keeps no setting with which it would see none. Saying where Wica reads the address of visitors always needs the administrator, because whoever writes that header chooses where they seem to come from.

### Without email, a password keeps an address it does not confirm

Until an administrator sets how emails leave, a person makes an account with a password and types an address. Two people may type the same one, and each has their own account. An account made then keeps signing in with its password once emails leave. Its person is offered to confirm the address.

### An administrator can always let someone in again

Where Wica lets people in itself, an administrator can make a link that lets one person in, once, whether emails leave or not: someone may have lost their mailbox too. They can also give access back to someone an SSO cut, once this Wica no longer uses that SSO.

### Someone can always administer Wica

The last administrator cannot be removed, nor the last owner of an organization, and only those who still have access count. When an SSO or a directory cuts the last administrator, the cut holds, since the company decided it, and a command on the server names another.

### An address confirmed on both sides leads to the account

The first time an SSO signs someone in, the address it says it confirmed opens the account that confirmed the same address, unless that account is already known by this SSO. From then on the identifier alone opens it. The address the SSO confirms fills an empty one and never changes one. An address the SSO does not say it confirmed counts for nothing.

What passes between Wica and the SSO holds Wica's secret and says who a person is, so every address of the SSO is in https. An SSO on the same computer needs none.

### After a move to an SSO, people have two weeks once an administrator came in

Nothing asks an SSO about someone it never let in, so whoever left the company before would stay for ever. Everyone who had an account when the SSO took over therefore has to come in through it once. An SSO that is badly set would then cut everyone, the administrators included, and nobody could repair it from the screen. So nobody is cut until an administrator came in through this SSO, which shows that people can, and the two weeks of the others begin that day. After that, they are cut as someone who left is, and they find everything again by coming in through the SSO. Nobody is cut while the SSO does not answer or refuses Wica itself.

Until an administrator came in, and whenever nobody can, the administrators read on the screen what is wrong and what to change: the SSO is out of reach, it refuses the client or its secret, its answer proves nothing, or it says of nobody that it confirmed their address. Wica asks the SSO itself, without waiting for someone to fail. A person who cannot come in is only told to see an administrator, since the rest says how Wica is set.

### A link ties an account when the address cannot

An address that was never confirmed on one side finds no account. An administrator then makes a link that works once, within a day, for the account of one person, their own included. Whoever opens it signs in at the SSO, and that identity opens the account from then on. The link lets nobody in without the SSO, and it is used up only when the account is tied. Tying an account ends every other link given for it. It gives back the access that was taken from someone for not coming, and never the one a directory took. An administrator does not confirm an address in someone's place: a link is given to a person, whereas an address confirmed by mistake would open the account to its owner at the SSO.

There is no such link for an account the SSO already knows, and an identity that already has another account cannot take a second one. Every page tells a person who still has to come in only what will work for them: the address when it can find their account, and otherwise the link.

Before the move, the accounts show an administrator who has no confirmed address, by which an SSO finds them, beginning with the administrator.

### Nobody gets a second account without being told

While accounts from before the move are not tied to the SSO, someone it lets in and whom no account matches may well have one. Wica then makes none by itself. It says that no account was found, that an earlier one is still there and how an administrator ties it, and it makes a new one when the person says that they are new.

An SSO may be open to the whole world, so the rule of the administrators on who creates an account ([ADR 0036](0036-administrators-decide-who-creates-an-account.md)) holds for someone new who comes through it. Whom a directory created needs no invitation.

### Wica asks for the code of the first administrator at once

While nobody administers Wica, whoever comes in is asked at once for the code the server displayed, before anything else, and is then led to the settings of the instance. They may go on without it, and find it again in their profile.

### Whoever runs the server can always let someone in

A command on the server makes an account an administrator. Another one gives a link that lets one account in, once and soon, without any email, for whoever has no other way left. It also gives access back to someone who had lost it. They exist wherever Wica runs. With an SSO, that link ties the account to whoever comes in there with it. For an account the SSO already knows, there is no link to give, so the command says that the person comes in there, and what to change if the SSO is gone for good.

### The SSO says who still has access

Wica asks the SSO again, regularly, whether each person still has access. A no cuts the person at once: their sessions, their keys and their connected programs stop, and a program can no longer renew what it was given, their Wicamarades finish nothing and wake no more, and nothing is sent to their devices. Nothing is erased, and the person who comes back through the SSO finds everything again.

Only a clear no about the person cuts them. An SSO that does not answer, or that refuses Wica itself, cuts nobody. Some SSOs say no in words that may also be about Wica: such a no counts only when the SSO says yes of someone else at the same moment. When an SSO gives Wica nothing to ask with, a person comes in again each day, and loses access when they have not come back for a month.

### A directory may tell Wica sooner, and gives the roles

With an SSO, an administrator may let the company's directory tell Wica who arrives, who leaves and which groups they are in, through SCIM. It is set on the screen, with a token Wica makes and shows once. Whom the directory cut, the directory alone brings back.

The SSO and the directory must name a person in the same way, or the directory could not cut whoever comes in. An administrator says in which claim the SSO gives the identifier the directory uses, which is the usual one unless they change it, and a claim that a person can edit or that several share is refused. While a directory is connected, someone it seems to know under another identifier gets no second account, and is told to see an administrator.

A group gives its members the role an administrator chose for it in an organization, and the directory then decides who is a member there. What an SSO says of organizations or roles at a sign-in is not read, so that one source decides. Letting a directory say who has access, and which roles its groups give, always needs the administrator.

## Consequences

Whoever hosts Wica chooses once, and people see one page with one obvious thing to press.

A company whose directory speaks only LDAP or SAML puts an OpenID Connect provider in front of it. A Wica open to the public can no longer show the buttons of several providers.

Wica keeps its own code for passwords, links and sessions, which must follow the published guidance as it changes.

When an SSO gives the address of someone who left to someone else, before the first one came in through it, the second one reaches the first one's account. Whoever moves a Wica to an SSO checks that addresses are not given again.

Someone cut is cut within the time Wica leaves between two questions, and not at the instant they leave. A directory that speaks SCIM shortens it.

Someone who tries from many places at once can use up the turns of one address while they go on. Its person then comes in from a browser they used before, with a passkey or by a link.

Someone who never confirmed an address cannot be found by an SSO, and needs a link from an administrator. While one person from before the move is still unknown to the SSO, everyone new answers one question more before their account is made. A Wica whose administrators never come in through their SSO keeps the access of people who left the company, and says so to those administrators on every page.
