---
name: wica-prompts
description: Use before writing, changing or judging a text that Wica gives to its own agents, for example their instructions, a skill that comes with Wica, a note that wakes them or the description of a tool. Also use when an agent of Wica does not behave as wanted.
---

# wica-prompts

A text for an agent of Wica says what the agent does. A text that gives only aims and limits leaves the agent to guess the action, and a small model guesses badly or does nothing.

## Write what to do

Start from a moment the agent can recognize, then say what it does in that moment, with the means it really has. For example, "come back when something happens" is an aim, while "when something has to happen later, set a timer before you end your answer" is an action.

Give the reason when it helps the agent act well in a case the text does not name.

Test: for each sentence, ask what the agent does differently at its next step because of it. If you cannot name an action, rewrite the sentence as one or remove it.

Test: for each action, find in the code the tool or the information it needs. If the agent does not receive it, the sentence asks for something impossible.

## Give a check rather than a wish

When the agent has to judge its own work, give it a semi-concrete test: a short procedure in words that ends in a yes or a no, and that still leaves the judgement to the agent. Saying what a good result is like does not help it, because it will find its own work good. For example, "keep your notes useful" is a wish, while "ask whether this will still be true in a month; if not, write in the note when it stops being true" is a test.

Test: picture an agent that has followed the sentence badly and believes it did well. If nothing in the text would show it the mistake, the check is missing.

## Try it on the model

A text is judged by what the agent does with it, not by how it reads. Try it in conversations with people who differ in what they want and in how they speak, on the model that development allows. Before each one, write down what the agent should do at each moment the text names, then compare with what it did.

When it did something else, find the sentence that should have led it there. If there is none, write it. If there is one, make its moment or its action clearer, rather than adding a second sentence that says the same thing louder.
