# 0097. A guest asks for an account, and an administrator answers

Status: enforced, 2026-12-29, by the conformance suite of the storage of the accounts, by the tests of the requests, and by a browser test in which a guest asks, an administrator accepts, and the guest makes the account and keeps their conversation. It adds to the section "An administrator setting says who creates an account" of [ADR 0036](0036-administrators-decide-who-creates-an-account.md).

## Context

Someone who opens a link to a Wicamarade without an account becomes a guest, and stays the same person when they make one ([ADR 0083](0083-a-guest-is-a-person-whose-proof-is-a-key.md), [ADR 0087](0087-a-link-is-an-access-of-its-own-and-the-only-way-to-be-a-guest.md)). Wica offered every guest to create an account. Where accounts are created on invitation ([ADR 0036](0036-administrators-decide-who-creates-an-account.md)), that offer led to a refusal, and the guest had to find an administrator by themself.

Anyone who may share a room may make a link to it. If a link were an invitation, whoever shares would decide who has an account, in the place of the administrators.

## Decision

### A link is not an invitation to create an account

A guest who came by a link creates an account only by the rule that holds for everyone. The link gives them the room, and nothing about an account.

### Where accounts are created on invitation, a guest asks for one

The guest gives their address and asks. They see that the request waits, then what was answered.

No request is offered where anyone may create an account, nor where the directory of a company decides who has one. A request that waits when the rule changes is shown to nobody while no request is offered.

### An administrator answers, and an accepted request is an invitation

An administrator accepts or refuses in one press, among what waits for them and in the list of the accounts. Accepting invites the address, in the same step as the answer. What follows is what follows an invitation: the address is confirmed the same way ([ADR 0081](0081-one-way-in-at-a-time-and-accounts-that-belong-to-wica.md)), and the guest who makes the account keeps everything they had.

A Wicamarade may only propose to accept, and never refuses, since a request is a person's to judge.

### One request waits for a guest, and one for an address

A guest who asks again while they wait corrects their address, in the place of the first request. Guests who give the same address make one request for the administrators, and the answer is for all of them.

### Requests are limited, and a refused guest waits

What one guest, one place on the network, one link and everyone together may ask in a period is limited, so a link that circulates neither floods the administrators nor takes the turn of the guests of other links. A guest who was refused asks again only after some days.

### The answer never says whether an address has an account

The guest gets the same answer, and sees the same state, for an address that has an account, for one that another guest already gave, and for any other.

## Consequences

An administrator decides from the address alone, which its guest only typed. Whoever has the mailbox gets the account. On a Wica that sends no email, whoever first creates an account with the accepted address gets it, as for an invitation.

A guest reads the answer where they asked, in the browser that holds their key: nothing is sent to an address they only typed.

Someone refused may open the link in another browser and ask as someone new. The limits of the link and of the place are what holds them then.
