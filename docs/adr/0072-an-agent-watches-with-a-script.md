# 0072. An agent watches for something with a script, which decides whether to wake it

Status: enforced, 2026-12-26, by the conformance suite of the engine, which holds the attacks against it and runs on every way Wica runs a script, by the storage suites, and by the tests of the checks, which hold that a call is made once over a wait, a restart, a stop and a pause, also when these come at random moments, that what is put away cannot be altered, and that stopping an agent stops its checks. No check covers the limit on computing that a hosting platform sets itself. It adds to [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md).

## Context

An agent wakes at a date or repeatedly. To watch for something, such as an answer in a mailbox, it woke each time, called its model, and most often found nothing. Each of these wake-ups cost a model call and one of the day's wake-ups.

A script can tell whether there is something to do. But a script is code that a model wrote, sometimes after it read a text from a stranger. It may loop without end, fill the memory, or try to reach what is around it.

The person may take hours to agree to a call. The server may restart meanwhile, and the engine may be updated. An engine can save its whole memory and restore it later, but it does not check what it restores, and another version may not read it.

## Decision

### A script decides, without a model, whether to wake its agent

An agent gives a script and how often it runs. Each run answers no, and nothing happens, or yes with a prompt, and the agent wakes with that prompt. A run may keep a small value for the next one. No model is called to run a script.

### A script has every tool of its agent, and nothing else

A call of a script passes through the same permissions as a call of its agent. No list says which tools a script may use, because such a list would have to be kept up to date. The tools that act on the turn of a conversation are the exception, since a script has no turn. A script reaches no network, no file, no secret and no other part of Wica, and everything that enters or leaves it is plain data.

A call that needs the person waits for them, and the check does not run again meanwhile. A refusal by the person ends the check and wakes its agent, so that the person is not asked the same thing at each run.

### A run goes on by starting again, with the replies it already had

Wica keeps each call with its reply before the script goes on. After a wait or a restart, the script starts again from its first line and receives the kept replies, and only the calls that follow are made. The script sees one time, that of the start of its run, and one sequence of random numbers, so it makes the same calls again. A run that makes other calls ends with an error.

Each call also has an identifier that stays the same, under which Wica makes it once ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)).

### A run that is stopped is held, not lost

When someone stops a check, pauses its agent or stops the agent's work, the run under way is held with the calls it made and their replies. What it was asking the person is withdrawn. Once the check is put back or the agent resumes, the run goes on from there: it makes no call again, and asks the person again only for what was still waiting. The calls are kept as long as the check can be put back, and are erased after that.

A call may be under way at the moment of the stop, so that nobody knows whether it acted. It is not made again. The script reads that its result is unknown, and the agent is woken to look, whatever the run answers.

A check never disappears because it was stopped, even during its first run: only a first run that fails keeps a check from being set. The agent that was setting it reads what became of it.

### What is put away is sealed

The calls of a run are encrypted and authenticated under the master key of the instance, for one run of one check, with its script and what it remembered. A reply that was changed, or moved to another run, ends the run without a call. An instance without a master key therefore has no checks. The seal does not cover the check itself: whoever can write the storage of Wica can also start a run again or set a check, as they can wake any agent.

### Everything a run uses is limited by count

The limits count steps, memory, calls and characters rather than seconds, so a script passes or fails alike on every platform. Where Wica can start a process, a run has its own, which receives nothing of Wica's environment and is killed when it computes for too long. Elsewhere, only the platform's own limit on computing ends what the counts do not see. The steps are counted, not what each one costs, and such a platform may show no time passing while code runs, so nothing inside can measure it.

An error says which limit was passed or what failed, and where in the script. It is written for the model that repairs it.

### A check is proven when it is set, and repaired when it breaks

The script runs once as soon as the agent gives it, and a script that fails is not set. After several failures in a row the check stops, and its agent wakes with the error and the script. The start of a run is written before its script computes, so a run that never ends, because the platform or the server stopped, counts as a failure too. It is then taken up alone, so that a script that ends everything around it is not confused with one that ran beside it.

### A check belongs to its agent

Pausing an agent, or putting it in the trash, stops its checks. Stopping its work holds their runs under way until their next time. What a script calls and the wake-ups it causes count as the agent's. What wakes the agent after a run that made calls is treated as text from outside, because it may hold what those calls gave back.

## Consequences

An agent can watch something every few minutes at no model cost.

A script that makes several calls runs again from its start after each wait, which costs a little computing. Its author has nothing to do for it.

A run held for a long time goes on with the replies it had then, and with the time at which it started.

If Wica stops between a call that only reads and the moment its reply is kept, that call may be read again. A call that changes something is never made again: when Wica cannot know whether it was made, it says so to the script and to its agent.

On a hosting platform that starts no process, how long a script computes stays unbounded by Wica. A search through a long text, a sort without a function, reading or writing large JSON, changing the case of a long text or multiplying big numbers can hold everything that runs with it until the platform ends it. What runs with it is that person's own agents, which come back afterwards, and the check stops after a few such runs.

The data of a call is not held against the schema of its tool before the call, because some schemas take very long to check on large data. The tool answers for what it receives.
