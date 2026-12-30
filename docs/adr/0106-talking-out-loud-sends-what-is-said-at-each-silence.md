# 0106. Talking out loud with an agent sends what is said at each silence

Status: enforced in part, 2026-12-30, by tests on sounds made for them, that a pause of two seconds inside a sentence does not end it, that a silence, a steady noise and knocks send nothing, that a sentence leaves without the silence around it, and that what a press cuts is given back instead of sent. A browser check holds, with an invented voice, the whole exchange, that leaving the room releases the microphone and that a request stops it. No real microphone and no real provider was tried yet. It replaces the section "What is dictated is corrected before it is sent" of [ADR 0103](0103-the-voice-has-two-parts-each-paid-like-a-call-to-a-model.md) while a person talks out loud, and only then.

## Context

Dictating a message takes a press to begin, one to end and one to send, and hearing the answer takes another ([ADR 0103](0103-the-voice-has-two-parts-each-paid-like-a-call-to-a-model.md)). For someone whose hands cost them effort, a conversation is then four presses for each thing said.

Someone who speaks slowly and with effort stops in the middle of a sentence for longer than most people do between two.

## Decision

### One press lets everything said leave until another press

While a person talks out loud with an agent, what they say leaves as their message once they fall silent, without being shown to them first. The answer is then read aloud, and Wica listens again. The press that begins is their agreement to this, for this room and until it stops. A dictation outside of it still goes to the field.

### The end of a sentence is a long silence, found on the person's device

The device compares the level of the sound with the noise of the room. No model and no service decides when the person has finished. The silence is long enough for someone who looks for their words, even though everyone then waits longer for the answer.

### A silence and a steady noise send nothing

Only a stretch where a voice was found leaves the device, without the silence around it. Nothing else is sent, so nothing else is paid.

### Wica never listens while it reads aloud

What it says would come back as the words of the person.

### It stops as soon as the person must act on the screen

A request for a permission or a question stops it, because only a button allows a call ([ADR 0096](0096-only-a-button-allows-a-call-and-the-four-answers-are-the-same-everywhere.md)). A failure of the microphone, of the network, of a payment or of the agent stops it too, and Wica says why. So does a message that Wica refuses, or that is taken back before it left, because no answer would come. Leaving the room stops it. The microphone is released each time.

### What was said and did not leave goes to the field

However it stops, by a press, by leaving the room or by itself, the microphone is released first. What the person was saying is then written down in the message field of that room, and is not sent. When nothing was said, nothing is written down and nothing is paid. When it cannot be written down, Wica says so.

## Consequences

A word heard wrongly reaches the agent before the person can correct it.

A sound that rises and falls like a voice, such as a television, is taken for one, and is paid for.

What an agent says later by itself, for example once another agent answered it, is not read aloud.
