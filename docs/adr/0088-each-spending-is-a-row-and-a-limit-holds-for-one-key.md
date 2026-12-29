# 0088. Each spending is a row, taken before it is spent, and a limit holds for the key it is set on

Status: enforced, 2026-12-29, by the conformance suite of the ledger on each database, by a test of a month where everything that can be spent was, in which the rows, the page, the meter, the limits and a bank give the same amount, by tests in which many calls leave at the same instant for the last of a limit, by tests that cut a call at each moment it can be cut, by a test in which everything Wica asks of a provider finds its row already written, and by a rule on the dependencies that lets nothing but the meter make the call of a model or of a search by meaning. It replaces, in [ADR 0003](0003-wica-for-a-single-person.md), that a Wica of one person counts nothing; in [ADR 0005](0005-hierarchical-quotas.md), what counts at a level and when it is counted; and in [ADR 0028](0028-settings-without-secrets-section.md), that the cost of a call is always an amount at the provider's prices.

## Context

A person pays the providers of their models themself, with keys of their own, and may also use the key of an organization or of the instance. Some access is a subscription, whose use costs nothing more. Some models have no known price, for example one that runs on a computer of the person.

Wica kept one total for each person and month. The total mixed the keys, counted a subscription as money, counted a model without a price at an amount nobody gave, and left out the calls that no conversation makes. What someone paid with their own key filled the limits others had set. A limit was checked before a call and its cost added after, so several calls at the same instant passed it together.

## Decision

### Whatever is paid for writes a row

Each call to a provider that is paid for writes one row, which says when it was, who asked, for which Wicamarade, on whose key, for which model, how many tokens it took, and what it cost. What it cost is an amount of money, or that a subscription includes it, or that its price is unknown. An unknown price is never read as nothing.

This holds for whatever calls a provider: a reply, a search by meaning, the trial of a key. It holds on a Wica of one person too, because the person pays there as well.

Every total Wica shows or checks is a sum of these rows. Nothing else keeps a total.

### The place of a call is taken before it leaves

The row is written before the call, at the most the call can cost, in the same step that checks that there is room for it. Two calls at the same instant therefore never pass a limit together. When the call ends, the row says what it cost and gives back the rest. The longest reply is shortened to what is left, as long as it stays a useful one, and the call is refused otherwise.

A row goes away only when the provider refused the call, or never had it. A server that stands before the provider and got no answer from it refused nothing.

Any other call that was cut counts what its provider reported. Without a report it counts as an estimate that is never less than the truth. What it read is the exact count of the call before it in the conversation, and at most one token for each byte added since. What it wrote is counted the same way from what arrived. Where something may have been written that Wica did not see, such as a hidden thought or the call of a tool under way, the whole place stays counted. A place taken by a process that ended becomes an estimate after a while, so none stays taken for ever.

A call that may already have cost something is not made again by itself.

### What is held is not spent

A place taken is money held, not money spent, and the two are never said as one. When only what other calls hold stands in the way, a call waits a little for them to end, then says that they hold the rest, and nobody is asked for credit.

### A limit holds for the key it is set on

A limit is set by whoever a key belongs to, and only what is spent on that key fills it: the limit of an organization counts what its key pays, and the limit of the instance what the instance pays. What someone pays with a key of their own is their own affair. A limit that would hold for nothing, because another key pays, is refused with the reason. The levels and the shares of [ADR 0005](0005-hierarchical-quotas.md) hold within one key.

A subscription costs nothing more, so it fills no limit. A model whose price is unknown is refused where a limit applies, because a limit that cannot count is none, and the refusal says who can give the price. Whoever the key belongs to can give the price of a model, and zero is a price. Elsewhere the call passes, and shows as an unknown price.

The month of a limit is the same for everyone, and a limit says when it starts again. The days and the month a person reads on the page are those of their own time zone.

### Each one reads what they pay, and nobody reads what was said

A person reads what their own keys spent. Whoever administers an organization or the instance reads what its key spent and how much of it each person did, never for which conversation. A member reads what they spent of it themself.

What was spent stays for whoever paid once the person, the Wicamarade or the key is gone, without the name of the person erased.

## Consequences

The totals of before have no detail and mix keys. They stay readable, apart, and fill no limit.

A provider that counts more tokens than its largest call allows can still cost more than the place taken. The row then says what it really cost.

A person who stops a reply while the model thinks, or writes the call of a tool, has the whole place counted when the provider did not say what it took.

Before this record, a model whose price nobody gave was given a dollar for each million tokens, which nothing tells from a dollar someone chose. Such a price is kept, and the pages that show it say so.
