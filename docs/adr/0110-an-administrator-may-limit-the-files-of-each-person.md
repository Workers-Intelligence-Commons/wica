# 0110. An administrator may limit what the files of each person take together

Status: enforced, 2026-12-30, by the conformance suite of the records of the files, on each database, and by tests that files sent at once never pass the limit together, that each counts for the person its conversation belongs to, that only they read what they use, that a file of a tool that does not fit gives its place to words, and that a lower limit erases nothing.

## Context

The administrator of an instance sets the largest file it keeps ([ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md)), and nothing limits how many of them a person has. The files live in a store that someone pays for ([ADR 0072](0072-files-live-in-a-store-of-their-own.md)), and they come in many ways: a person sends one, a tool returns one, one is copied to a shelf or into another conversation.

## Decision

### The limit is a setting of the instance, and there is none until someone sets it

It is one number for each person, the same for everyone. While it is absent, nothing is counted and nothing is shown. A Wica of one person has the same setting.

### A file counts for the person its conversation belongs to

Whoever sent it, and whatever brought it, it is theirs, because it goes with their conversation and only they erase it for good. Each copy counts, since each one has its own bytes. A file that is being copied to another place of the store counts once, because that is the doing of the administrator.

The files that are whole count, and so do those that may still be arriving. One that stopped arriving no longer counts once its bytes can no longer come. One that is being removed, or that was lost with a service Wica left, does not count, because the person can do nothing more about it.

What a shelf keeps as words in the database, a page included, is no file and does not count.

### A file is counted and written down in one step, before its bytes

The record of a file comes before its bytes, so the count and the record are written together, one file of a person at a time. Several files sent at once therefore count each other and cannot pass the limit together. A file that does not fit is refused before any of its bytes is kept.

### A refusal says what to do, and tells what someone uses to them alone

The person reads the size of the file, what they use, the limit and how to make room. Someone else who adds a file to a conversation shared with them reads only that its owner has no room left.

### A file of a tool that does not fit gives its place to words

The tool already ran, and running it again could act twice, so the turn goes on. The conversation says that a file was returned and why it is not there, as it does for a file that is too large.

### A lower limit erases nothing

Someone who already has more keeps everything, and adds no file until they made room.

## Consequences

An administrator knows the most that the files of their instance can take, for the number of people it has.

A conversation in the trash still counts until it is erased for good, so a person who wants room at once has to erase it.

A quick question whose files are to go with a new agent needs room for them twice, since the agent receives copies.
