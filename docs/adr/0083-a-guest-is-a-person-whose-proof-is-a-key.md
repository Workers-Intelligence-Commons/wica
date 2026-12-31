# 0083. A guest is a person whose way in is a key their browser holds

Status: enforced, 2026-12-28, by the conformance suite of the authentication's storage, by the tests of guests and of their sign-in on every way in, and by the migration test. It replaces the section "A guest is a person who has no account yet" of [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), except the limits of a guest and their being forgotten after 30 idle days. [ADR 0087](0087-a-link-is-an-access-of-its-own-and-the-only-way-to-be-a-guest.md) replaces what lets someone become a guest and the section "What can be shared with a guest is a room, to read or to talk". [ADR 0089](0089-a-bank-lends-credit-on-a-key-never-the-key.md) replaces, for the Wicamarades a guest made, that their conversations go to the account they already had.

## Context

A guest was a person whose identifier began with a word that said so, and the code read that word to know what they may do. When a guest made an account, the account was another person, and their conversations moved to it. A move can stop half-way, and what named the guest had to be found and changed everywhere.

Accounts belong to Wica, and a person has one or more ways in ([ADR 0081](0081-one-way-in-at-a-time-and-accounts-that-belong-to-wica.md)).

## Decision

### A guest is a row like any other person

A guest is a person, with an identifier like everyone's. Nothing in it says that they are a guest.

### Their way in is a random key

What makes someone a guest is that their only way in is a key. Their browser holds the key in a cookie that pages cannot read, and Wica keeps only a hash of it.

### Making an account changes nothing but the way in

A guest who makes an account gets a way in of that account, and loses the key. They stay the same person, so their conversations stay where they are.

A guest who signs in to an account that already exists has two people to join. Their conversations then go to the account.

### What can be shared with a guest is a room, to read or to talk

A guest reads or talks in a room shared with them by name. They manage nothing, and no other kind of thing is shared with them. What is shared with everyone on the instance is for those who have an account, so a guest gets nothing from it.

## Consequences

A guest who loses the cookie loses the way back, as before.

The date an account was made is, for someone who came as a guest, the day they first came.
