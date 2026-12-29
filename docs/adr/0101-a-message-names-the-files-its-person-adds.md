# 0101. A message names the files its person adds, and a model reads what it can of them

Status: enforced, 2026-12-29, by tests that follow a file from the person to the model on each way Wica is deployed, as its person, as someone who may not read the conversation and as a guest, by tests of what each kind of model receives, and by a browser test that adds one by choosing, pasting and dropping.

## Context

People send a photo of a letter or a document rather than copying its words. Wica keeps files ([ADR 0072](0072-files-live-in-a-store-of-their-own.md)), but a message held words alone. Providers differ in what they take: one that receives a file it does not read refuses the whole request, or counts its bytes as text.

## Decision

### A file is given to Wica when its message is sent

Until then it stays on the device, so that a file the person takes back was never given to anyone. Then the file goes with the conversation, and the message names it. Whoever may read the conversation may read the file, and nobody else.

### A message opens only the files of its own conversation

A model receives the files of the conversation it answers, and for a Wicamarade in a channel, those of the channel. The name of any other file is told as a file that is not there, whoever wrote it.

### A model gets words where it can, and is told what it cannot open

A written text is given as its words, up to a limit that one call holds for all files, and the model reads that the rest is missing. Images are given to a model as images, and other kinds to those whose provider takes them. For what is left, the model reads that a file is there and that it cannot open it, so that it says so instead of guessing.

A model that refuses a request with a file is asked once more without its files. Otherwise the conversation, which keeps the file, could never go on.

### The file keeps its name and its place

The model reads the name of a file the person added and its identifier, so that it can speak of it and put it on the shelf ([ADR 0073](0073-each-room-has-a-shelf.md)). The person does the same in one press from the message.

## Consequences

A page that is reloaded before the message is sent loses the files that were added, and keeps the words.

Each answer reads the files of the conversation again, and pays for them again when the provider's cache does not hold them.
