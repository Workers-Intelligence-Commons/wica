# 0096. Wica speaks to each person in their language, English or French, and to the models in English

Status: followed, 2026-12-29. The types refuse a text that English names and French lacks, and one asked for by a name that does not exist. A check of the interface refuses a text written straight into a screen, a French text that lacks a value or a tag of the English one, and one that breaks the French rules on spaces and dashes. It names the screens still waiting for their translation, and a screen leaves that list for good. The conformance suite of the accounts holds that the choice of a person and the language of their device are kept apart, on each database. No check holds that a reason written by the server has its French words, nor that a French text says what the English one says.

## Context

The texts of Wica are written in English, inside the screens and inside the code of the server. Someone who does not read English cannot use Wica alone, although the interface is made to be understood by a person who knows nothing of agents ([ADR 0026](0026-interface-structure.md)).

Three kinds of texts reach a person. The interface writes most of them. The server writes the others: why it refused something, a notification ([ADR 0077](0077-what-makes-a-story-notifies-until-it-is-seen.md)), an email. A Wicamarade writes the last kind, and it already answers in the language it is spoken to in.

An agent reads some of the server's texts too, such as why a tool refused a call. These texts, like the instructions and the descriptions of tools, were written and tried in English with the models.

## Decision

### Everything Wica writes to a person is in the language of that person

Wica speaks English and French. English is the source: a text is written in English first, and a text that has no French words yet shows in English.

A page is in the language of the browser or the system, or in English when Wica does not speak it. The person can choose another one beside the theme. Wica keeps that choice for them on every device, and their agents can make it when asked ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)).

What the server answers to a page is in the language that page shows, which each request names. This includes an email that the request sends, also to someone who has no account yet.

What the server writes without a request, such as a notification, is in the language the person chose. When they chose none, it is in the language of the device they used last, which its page tells Wica.

### What a model reads stays in English

Instructions, descriptions of tools, notes that wake an agent and the results of tools are in English whatever the person reads. When the same sentence goes to an agent and to a page, the agent receives it in English, and it is translated only where it leaves for the page.

### A text lives outside the screen that shows it

A screen names a text by its area and its key. Each area has one file in each language, so that a person who translates reads whole sentences in one place, and so that two people can translate two areas at once.

A sentence is translated whole. A value, such as a name or a number, has its place inside the sentence, and no sentence is put together from pieces, because the order of words and the agreement change with the language. The plural, a date, a number and a list are written by the rules of the language.

### French says « tu » and keeps the words of daily life

French speaks to the person with « tu », in plain and familiar words. It translates what the sentence does at its place on the screen, not each of its words. The words that the interface keeps from the person in English are kept from them in French too.

## Consequences

Someone who reads French and no English can use Wica alone.

Every new text costs two sentences and a name, and whoever writes it needs both languages. Another language needs its own files and no change to a screen.

The reason of a refusal keeps one English sentence through every part of the server, so an agent reads what it read before. The cost is that a change to that sentence loses its translation until the French side follows, and the person then reads English.

Emails and notifications follow a device only once a page of Wica was opened on it by someone signed in.
