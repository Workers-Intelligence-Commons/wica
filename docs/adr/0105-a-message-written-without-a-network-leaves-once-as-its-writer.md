# 0105. A message written without a network waits on the device, and leaves once, in order, as the person who wrote it

Status: enforced in part, 2026-12-30, by tests that a message sent again is taken once in the whole thread, every branch and the queue included, that only its writer sends it, that it answers no request its writer had not seen, in a conversation and in a channel, on one server and with each person's agents apart, that a device sends the messages of each conversation in the order they were written, whatever becomes of those of another, and that it keeps the words of a refused one. A browser check holds that a page opened once opens without a network. No check holds the sign-out without one.

## Context

A phone loses its network often, and a page that needs Wica to open leaves the person with nothing to write in. The device already keeps a copy of what the person reads ([ADR 0011](0011-log-based-sync.md)), but a message they wrote stayed in its field, and they had to come back and send it again.

A message that leaves by itself later can go wrong in ways a message sent at once does not. The answer to a first try may be lost while the message arrived. The agent may have begun a new conversation meanwhile, in which nothing shows that the message came. Another person may be signed in on the device by then.

## Decision

### The interface opens without a network, from its own files alone

Once Wica was opened on a device, its interface opens there without a network. The device keeps the files of the interface, the copy of what the person reads, and who Wica last said the person is. No answer of Wica is kept with the files of the interface. An interface opened with a network always comes from the network.

Who the person is, as the device keeps it, only opens the page. Wica is asked again as soon as it answers, and its answer replaces what was kept.

### A message waits in its conversation until Wica answers

A message of words written while Wica is out of reach is kept on the device, shows in its conversation as waiting, and can be taken back until it leaves. The messages of a conversation leave one after the other, in the order they were written, as soon as Wica answers and a page of Wica is open. Each conversation sends its own apart, so one that Wica does not take for now delays only what was written after it in the same conversation. Files do not wait: they are sent when Wica answers.

### A message sent again arrives once

A message keeps one identifier from the moment it is written. A try that failed on the way, or behind Wica, may have arrived all the same, so the message is kept and the next try says that there was one before. Wica then looks for the message in the whole thread, every branch included, before it takes it. A message Wica already has is neither delivered again nor taken as an answer to what the agent asked since.

### A message answers only what its writer had seen

The words of a person answer the request that waits for them ([ADR 0096](0096-only-a-button-allows-a-call-and-the-four-answers-are-the-same-everywhere.md)). A message that waited says how far its writer had read, in the conversation and in each seat of a channel, and it answers no request that came after. Such a request goes on waiting, and the message is a message like another.

### A message leaves as the person who wrote it, or not at all

A message that waits names its writer, and Wica refuses it when the session is another person's. It then goes on waiting for its writer. Signing out forgets the messages that wait, with everything else of the person on the device.

### A message Wica refuses stays with its words

A message Wica refuses once it is back shows that it was not sent and why, and keeps its words, until the person sends it again or takes it back. Those written after it leave all the same. When its conversation no longer opens, the message shows in its place there, where it can still be read and taken back.

### Signing out needs no network

Signing out forgets the person on the device at once and shows them signed out, whether Wica answers or not. When it does not, the device keeps one mark, which names the session to end and holds nothing else of the person. A page opened there later ends that session before it asks Wica anything else, so nothing of that person is read or shown. It ends that session alone, so whoever signed in since stays signed in.

## Consequences

A person writes when they want to, and finds the message sent.

A message waits as long as no page of Wica is open on the device, since nothing sends it in the background.

A message taken back after a try whose answer was lost may have arrived, and the interface says so.

A session left by a sign-out without a network stays valid on Wica until a page is opened on that device with a network, or until it expires.

A device where the person did not sign out opens what it keeps without asking Wica, as a messaging application does.
