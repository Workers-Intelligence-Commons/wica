# 0092. A page asks the application only for what is on a short list, which the application checks

Status: followed, 2026-12-29. Tests hold which addresses a page may reach and that no request outside the lists passes. A trial with a page that tries everything the application offers it holds the rest on Linux, and `ready` does not run it.

## Context

The window of the application shows the interface of the Wica the person chose, which can be the Wica of anyone. That page runs on the person's computer, beside their files, their local Wica and the programs that listen on their network.

A page in a browser reaches none of this. An application can give its pages far more than a browser does, by mistake as well as by choice.

## Decision

### A page of a Wica is worth a page in a browser

It has no access to the files, the processes or the settings of the computer. It cannot open a page of the application, nor act in one. Each Wica has a store of its own, so none reads what another left.

### It may ask three things

It may have the application show its settings, where only the person acts. It may ask which of the person's machines this computer is, and gets no answer when the computer is not a machine of that Wica. It may hear that this computer has just been connected to it. A frame inside the page may ask nothing.

### A Wica elsewhere hears the microphone only after the person allows it

Dictation needs the microphone. The first time a Wica elsewhere asks for it, the application asks the person in a window of its own that names that Wica. Nothing is given before the answer, and several requests bring one question. The answer is kept for that Wica, a refusal as much as an agreement, and the person changes it in the settings of the application. A question closed without an answer is a refusal, since the page would otherwise ask again without end. A frame inside the page never hears the microphone.

The Wica of this computer needs no leave, because it is the person's own. No page gets the camera.

### The application's own pages ask more, and are checked too

Each request is on a list, with its fields and their types. The application refuses anything else, whoever sends it. A folder or an application the agents may use is picked in a window the page does not control, or among those the application found itself.

### A Wica elsewhere never reaches this computer by its address

Nothing its page loads goes to this computer, by a number or by a name that leads to it. It goes to the network around the computer only when that Wica is itself on this network. The addresses decide, not the names, since whoever owns a name chooses where it leads.

### A press meant for a page never acts in the application

A page chooses when a window of the application comes in front. The buttons of such a window therefore take no press for a moment.

### A link leaves by the person's browser

A link that leads out of the chosen Wica opens in the browser. A link to a Wica opens in the application when the person asks for it from their browser, and one to a Wica they have not chosen asks them first.

## Consequences

The settings of a computer cannot be changed from the page of a Wica elsewhere, even by the person: they do it in the application.

A Wica on the person's own network works, and its page reaches that network, as in a browser.

The name is read once to decide and once more to connect, so a name whose answer changes in between can still pass. A page gains by it what it could already ask of a browser.
