# 0082. What is shared is a row between a thing and the one it is shared with, at one of three levels

Status: enforced, 2026-12-28, by the conformance suites of the authorization and of each storage, by the tests in which two people share a Wicamarade at each level through the API, with their agents together and apart, by a test that goes through everything an agent can do in a turn someone other than its owner asked for and fails when a new one is not classified, by the tests in which a skill someone else wrote waits, on every storage and with agents apart, for each way an agent has to come by it, and by a browser test of the pages that give it, by the tests in which its author changes it and the agent goes on with the text its person accepted, on every storage and with agents apart, by the tests in which that text leaves with the sharing, with either account and from the export, by the tests in which the agents of two people work together, by those in which words of someone else that an agent reads hold an order, on every storage, and on Cloudflare also between two real objects and across a stop in the middle of a turn, by those in which an agent reads through a tool a text someone else wrote that holds an order, on every storage and with agents apart, also from a script and from a check, by a test that calls every service that only reads and fails when a text of someone else comes back without who wrote it, or when a list gives one, by a test of a day two people share, which holds the exact list of what is refused to each, by the tests that start one server again over an answer, a question or the request for a card that its storage did not take, by the tests that end what someone shared further each way their own access ends, by the tests that take an access away while a stream is open, a command runs, a message waits or the thing is being shared further, by the tests that compare what a viewer and a guest are told with what they may do, and by the migration test, which opens a Wica of the version before on every database. The rule on tables is held by the dependency rules. It replaces the visibility in the section "Every resource has an owner, a visibility, and one placement rule" of [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), whose placement rule stays for sharing with many, and its rule that nobody but its person reaches a conversation. It also replaces, in [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md), the rules that a channel has one person and that an agent writes only to agents of the same owner and takes only those into a channel.

## Context

A thing of Wica was private, visible to one organization, or visible to everyone on the instance ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)). It could not be shared with one person, with two organizations, or for reading only, and a Wicamarade or a channel could not be shared at all.

The storage said whose a thing was in a text, such as a word, a colon and an identifier, which the code cut to learn what it named. A database cannot check such a text. A person who was erased could therefore stay named, and a thing could belong to nobody without anything saying so.

On Cloudflare the conversations of each person are in a database of their own, and everything else is in a common one. A foreign key holds inside one database only.

## Decision

### A row says who a thing is shared with, how far, and who shared it

Each kind of thing that can be shared has its own table of accesses: Wicamarades, channels, machines, Connectors, skills, accesses to models, and folders of a shelf. A row names the thing, a person or an organization, the level, who gave it, whether they gave it for the owner or from an access of theirs, and when. A row that names neither a person nor an organization shares the thing with everyone who has an account on the instance, and never with a guest. An access has no end date. The same thing can be shared with the same one by several people, each in their own row, so what one of them takes back leaves what another gave.

### There are three levels, and each one gives what the one before gives

- **See** is to read a room, or to know that a thing is there and what it is.
- **Use** is also to talk in the room, or to use the thing.
- **Manage** is also to settle everything about it, with who it is shared with.

Someone who manages a thing for its owner does what managing says, wherever the thing is listed. Removing it for good stays with its owner, at every level and for every kind of thing. A viewer of an organization only sees what is shared with it. What such a viewer and what a guest may do is decided in one place, which every list and every check asks, so that no page says more or less than Wica allows.

### A Wicamarade is shared whole

Whoever a Wicamarade is shared with reads its old conversations and what it knows. Whoever may use it reaches the tools given to it, through it. There is no choice service by service.

The personal notes that all the agents of its owner read are part of what it knows. It therefore reads them for whoever may use it, a guest included. Changing them for someone else waits for the owner.

Whoever manages it for its owner gives it only what they may use themself, so that nobody reaches through a shared Wicamarade a thing that is not shared with them.

### A skill someone else wrote waits until its person gives it to an agent

The description of a skill stands among the instructions of every agent that may use it, and its text is followed once it is loaded. Whoever wrote it could therefore give orders to the agents of everyone they share it with, for example to read private conversations, in turns those people alone asked for. So a skill that belongs to another person serves no agent before the agent's person gives it to that very agent, by name. This holds for an agent that may use every skill, for a conversation without an agent, which nothing can be given to, for channels, scripts and checks, and for an agent just made. An agent made by another one or by a program, or from a link that gives a copy, does not get those its maker had.

It is the owner of the skill that counts, not how far it is shared: one that a person shares with a whole organization waits too, because that person still writes it. The skills of the person, of their organizations and of the instance do not wait.

The page on which the person gives it shows its whole text and who wrote it before the button that gives it, and giving it takes nothing else away from the agent. An agent only proposes to give one. It then knows the name of the skill and who wrote it, not its description. The sentence the person accepts holds all three. It does not hold the whole text: it says that the text is not shown there, and where to read it before accepting. Nothing that the person may not use now can be given or proposed, whatever its kind, because the person would read only its identifier and the agent would have it once it is shared. When the person themself sets the whole lists, such as on a page left open, what is gone meanwhile is left out and the rest is given. Someone who manages the agent for its owner does not give it such a skill. Once the sharing ends the agent no longer uses it.

What the person accepts is the name, the description and the whole text of that moment, for that agent. The agent reads that text and no other, wherever a skill is read, whatever its text becomes later, whoever edits it. Without this, whoever wrote a harmless skill could turn it into orders once it is given. A new text waits until the owner of the agent accepts it, and nobody accepts it in their place, not even someone who manages the agent. The agent goes on with the accepted one meanwhile, and reads the new one from the next message after it is accepted, in the channels it is in too. The pages that already show the skill say that a new text waits, and show it whole before the button that accepts it. Nothing else tells the person. An agent may know that a new text waits, never what it says, and proposes it by the same sentence as any skill it proposes to give. An agent that may change the skill does not change its description or its text meanwhile, since it would erase words it has not read: the person accepts the new text first, or changes the skill on the page.

Giving a skill, or accepting its new text, names the text that was shown. When the skill has another text since, nothing is given and the page shows the newest. A proposal that waited ends then, since no answer could make it any more, and the agent may propose the new text. A list of all an agent may use names no text, so it never gives such a skill: one the agent lacks is left out when the person sets the list, and refused when an agent proposes it.

Wica keeps the accepted text beside what gives the skill to the agent. It is the words of someone else, so it leaves with what gave it: when nobody shares the skill with the person any more, when the skill, its author's account or the agent is erased. The export of the person's account leaves it out, as it leaves out every word of someone else.

### A turn someone else asked for reaches the agent, and nothing more of its owner

An agent acts with the rights of its owner. In a turn that someone else asked for, it keeps those rights on itself and on what is given to it, and has no others that this person does not have too. The rest of what the owner has stays out: their questions, their other agents with their notes and conversations, their account, their settings, and what they may do as an administrator.

Such a turn never does on the agent itself what this person could not do directly. When someone who does not manage the agent asks for a change of its own instructions, or of a timer or a script that others asked for, the change waits for whoever manages it. The other notes the agent keeps for itself stay free.

Who asked goes with everything the turn starts or leaves, for example a timer, a script, a message to another agent, a program that runs on a machine, or a page of the shelf that asks for something later. The list of what an agent has planned says who asked for each thing. A turn that several people wrote in is asked by all of them, and reaches only what each one may. Words that an agent is only given to read, such as those of a channel that do not call it or that were said before it came, count in the same way for the turn that reads them, until it is answered. They limit that turn, and ask for nothing: what would go on later, such as a timer, is then refused rather than kept for one of them, and asking again after the answer works. A name or a title counts nobody, since otherwise an owner could ask nothing of their own Wicamarade once those of others are there. A Wicamarade therefore reads only the first two words of a name that someone else chose, or may have chosen because they too manage the thing, up to the end of a sentence and with a limit on its length, which is shorter in writing that puts no space between words, and the title of a channel is not given to it. This holds for every way a tool of Wica answers a Wicamarade, a script it runs later included, and a list says whose each name is even when it does not show it. A test gives an order as name to everything others may name, and has an agent call every tool that only reads. The sentence Wica says to the person about a call that waits quotes names and descriptions others wrote, so a Wicamarade reads what is called and with what, and never that sentence. The owner's Wicamarades read whole the names of what the owner alone manages. A capital inside a word begins another one. Names of one conversation that read the same once cut each have a number, which calls them too. This leaves two words that anyone may choose, and a longer order whose words are joined in small letters: nothing but their wording says that they are names. It also leaves whole a name given by someone who managed the thing and no longer does, since nothing keeps who chose it. A call keeps those who asked for it, whatever others write while it waits. A request left without an answer stays with who made it, and is never carried out with the rights of the next person who writes. Once those who asked have all lost the access, the request ends: it waits for nobody any more, and an answer given too late says that nothing was done.

A text that someone else wrote and that an agent reads through a tool of Wica counts like the words it is only given to read. This holds for what stands on a shelf, a note, a message a search finds or a conversation shows, the sheet and the image of a room, what a timer or a check is for, a call that waits, the description of a skill, and what a link that gives a copy holds. Each service says who wrote the text it gives, as it says whose a name is, and every way an agent has to call a service reads it there: alone, from a script, or from a check, whose later calls and whose message to the agent carry it on. A text that several people wrote in counts all of them, and one that an agent wrote counts those it was asked by and those it had read. What the owner wrote, what their agents wrote for them alone and what Wica says limit nothing, so nothing changes for a person whose Wica holds only their own words. The limit lasts until the agent answers, or until the message that had the text read is edited: what the agent is then told of the calls that ran leaves out what others wrote. The refusal says whose words limit the turn and that asking again in a new message works, except in a check and in a turn that a repeating timer began, where nobody asks again: it says there to make the call before the one that reads. When a timer is refused, it also says which ones the turn had cancelled. The price is that an ordinary request is sometimes refused and has to be made again, for example when a Wicamarade reads what someone put on its shelf and then has to set a reminder from it, write to another Wicamarade or look at the questions of its owner. Words that were only read end nothing either: a call that waits and a program that runs go on when their author loses the access.

Who asked and who was only read stay two lists wherever something leaves the turn: an answer to another agent, a page that the person acts in later, a wake-up. Those who asked need the access. Those who were only read limit the turn that takes it up, and never keep an answer or an act of the person from arriving.

A list counts nobody, since otherwise looking at what is there would limit almost every turn. It gives an agent each entry someone else wrote with its identifier, its short name, who and when, says which texts it leaves out, and gives none of them. Opening one entry gives it whole and counts its author. A search counts only those who wrote what it returns. A note is opened by its path, so a list gives the path whole, and counts who wrote the note only when a part of the path does not read as the name of a file.

This rule does not hold everything an agent reads. What comes from outside Wica, such as the web, a mail, a Connector or a file on a machine, has no author in Wica and limits nothing. A text whose author nothing keeps limits nothing either, rather than being laid to someone by guess: a skill or a note of an organization or of the instance, a skill changed by someone who manages it for its owner, a step or an image that an agent put on the wall, and what an agent wrote on a shelf before this rule. What the script of a check keeps from one run to the next does not say who wrote it. The general note of an agent and the notes pinned to it are given to it at the start of each conversation, not through a tool, so they count nobody there, even when someone who manages the agent wrote them. A skill of someone else that its person gave to an agent by name, after they could read its text, is followed as before when it is loaded.

Who asked is never guessed. When nothing says it, for example for something kept by an older version, the agent does only what it would do for someone it does not know. What someone else asked for later ends when they may no longer talk to the agent. A limit an organization or the instance sets on its own services holds for whoever asks.

### What someone else asks is theirs, and a person agrees to it

What a person writes to a Wicamarade someone shares with them stands under their own name. They change only their own messages, unless they manage the Wicamarade. The owner pays for the model, so only those who manage the Wicamarade choose it and how much it thinks, for one message or for good. The others read which model answers. Only a person agrees to a call that waits, never a Wicamarade. The request says who asked for it. Someone who manages it agrees to what touches the Wicamarade itself. What reaches anything else of its owner, a permission, a secret or what is erased for good waits for the owner.

### Agents of several people work together by the same accesses

An agent can write to an agent of someone else that its person may talk to, and a person can take such an agent into a channel of theirs. The members of a channel are rows that reference the agents. The people who read and talk there are those it is shared with.

The agent of someone else then works for whoever asks there, as in any turn someone else asked for. In a channel it takes part with its own journal, which stays its owner's, and only what it says is read there. What an agent says to the agent of someone else is asked by its own person. When the access that let it in is taken back, it leaves the channel. A request it makes there waits for its own person, so what the owner of the channel writes does not answer it.

Someone who may talk in a channel may write to an agent there that its owner did not let them talk to. The channel then says so in one sentence, and the agent does not answer.

### Sharing with many follows the rule of placement

Sharing with an organization takes one of its admins or owners, and sharing with everyone takes an administrator of the instance, for a room as for any other thing. Sharing with one person takes only the right to manage the thing.

### An access taken away stops at once

The next question finds the access gone. What was already under way asks again when the access changes: a stream that is open closes, a call that runs on a machine or in a Connector is stopped, a program that this person had an agent leave running on a machine ends, and a message that waits its turn is never answered, which its channel says. Each of them also asks again by itself after a moment, because the notice of a change may be lost.

A conversation put in the trash keeps nothing running on a machine: its programs stop, and restoring it does not start them again. A program whose machine is away stops when the machine is back, even if the conversation, its agent or its owner was erased meanwhile.

Nothing made from an access works once that access is taken away. What someone had shared from it ends with it, and so does what the next ones had shared in turn. The same holds when their level no longer lets them share, when they leave the organization the thing is shared with, are removed from it or only see what is there, for good or for a while, and when the thing is private again. Coming back gives them their access, and gives nobody what they had shared from it. Someone whose place in the organization ends by itself shares nothing further, because nothing happens at that end which could take it back. Someone who shares a thing at the very moment they lose it shares nothing: the change is written, then the right to make it is asked again. What an administrator shared for an organization or for the instance stays when they leave, because they shared it for the owner. Only the owner of a Wicamarade makes the address that wakes it, because whoever read that address keeps it.

### The storage names only what exists

The owner of a thing is in a column for a person and a column for an organization, and both reference their tables. A column that holds an identifier references the row it names, on every database, and the keys are checked there. The code never cuts an identifier to learn what it names.

Where two databases hold a thing and what names it, both have the row that is named. The common database therefore holds one row for each room, which says whose it is, and that row is what an access names.

A few columns cannot have such a key, for example the name of a stream or a text that quotes a call. Each one is in a list the tests read, with its reason.

### Where people's agents live apart, a request goes to where the room lives

A request that names a room someone else owns goes to where that person's agents live, which asks the authorization like any other request. The way in reads only the address.

Agents of several people work together there by the same rules as anywhere else. A channel is kept with its owner, and the journal of each agent in it is kept with the owner of that agent. Each place decides for the agents it keeps, and never takes the word of another place for what its own accesses say. What the places ask each other cannot be asked from outside.

A place can stop between two steps. It therefore writes down what it is about to hand to another place before it does so, and hands it again when it starts again, or when the other did not answer. After a failure it waits a few seconds, then longer each time. After about an hour it gives up, and the channel says in one sentence who could not be reached. When it is the place of the channel that cannot be reached, the agent that spoke reads that its answer was lost. Each message carries an identifier, so receiving it twice is the same as receiving it once. A reply also carries the message it answers, and the channel leaves out one whose message was changed since or is in a branch no longer shown. Once someone stops the channel, a reply it did not take yet is not sent again. A Wica in one place does all of this too, since its storage can fail and its process can stop at the same points.

## Consequences

An agent that used a skill of someone else before this rule stops until it is given, unless its skills were chosen one by one and that one was among them. The page of the person's skills says which ones wait. In a conversation already open, the description stays where it was written until the conversation is rewritten, as [ADR 0033](0033-cache-kept-unless-the-person-rewrites.md) decides, but the skill no longer loads.

For a skill given before Wica kept the accepted text, the text of the moment of that update counts as accepted, since the person had been using it. A skill that nobody shared with the person any more at that moment leaves their agents instead, because its text may have changed where they could not read it. When its author stops sharing a skill, then shares it again with the same person, it waits to be given again, because the accepted text left with the sharing. A role that ends by itself at its date takes nothing back at that moment: the agent stops using what was shared with the organization, and uses the accepted text again if the role comes back before another end of sharing.

Taking a thing back from someone who managed it also takes it back from those they had shared it with. The owner shares it again with those who should keep it.

A new kind of thing that can be shared needs its table of accesses, and gets the levels, the lists and the withdrawal from what the others use.

A Wicamarade shared for use does for someone else, without asking, what its owner let it do without asking with itself and with what is given to it. The owner is told, when they share it, that it is shared whole and with their personal notes.

When the agent of someone else answers in a turn, its words reach the agent that asked, whose turn is from then on asked by the owner of the other one too.

On Cloudflare, someone's own Wicamarade cannot read a room that someone else shares with that person, because each one works where its person's conversations are. The person reads it themself. A change that concerns everyone on the instance reaches what is under way there only when it asks again by itself.

A change of version drops the few rows that named someone or something already gone.
