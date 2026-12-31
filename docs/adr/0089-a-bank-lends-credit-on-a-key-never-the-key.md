# 0089. A bank lends credit on a key, never the key

Status: enforced, 2026-12-29, by the conformance suite of the banks on each database, by tests in which many calls at the same instant spend the last of a bank without passing it, on one server and with each person apart, by tests in which a bank ends during a reply in each way it can end, by tests in which what a bank pays for is shared again, by the test that goes through everything Wica answers as someone who is not its owner and looks for the key, and by a test in a browser in which a stranger opens the link of a bank, makes a Wicamarade and talks with it. It replaces, in [ADR 0087](0087-a-link-is-an-access-of-its-own-and-the-only-way-to-be-a-guest.md), that a link opens only a room and that a guest has nothing of their own, for a guest who came by the link of a bank; and in [ADR 0083](0083-a-guest-is-a-person-whose-proof-is-a-key.md), that what a guest had goes to the account they already had, for the Wicamarades they made.

## Context

Someone who has no key of a provider cannot use Wica. A friend or a relative who has one can pay for them, but giving them the key would let them spend without a limit, outside Wica as well.

The terms of several providers forbid sharing a subscription ([ADR 0022](0022-bring-your-own-model-access.md)).

## Decision

### A bank is an amount that may still be spent on one key

A person makes a bank on one of their own API keys. It has a name, an amount, and may have a limit for each person. The amount is what may still be spent through it, not money set aside: when the key itself has nothing left, the person is told that it is the key. A bank never rests on a subscription, and the person is told why.

The key stays where it is. No answer, no error and no log holds it, for its owner or for anyone.

### It is shared like any other thing, to use and nothing else

Its owner shares it with people by name or by a link, by the rules of [ADR 0082](0082-what-is-shared-is-a-row-between-two-things-that-exist.md), [ADR 0085](0085-people-find-each-other-by-an-exact-name-and-share-once-both-agree.md) and [ADR 0087](0087-a-link-is-an-access-of-its-own-and-the-only-way-to-be-a-guest.md). It is shared with persons only, one by one, never with an organization nor with everyone, because each one spends money of its owner. Nobody else manages it or shares it again.

What was shared with a bank paying for it stays paid by that bank, however many times it is shared again and by whatever link. Only its owner chooses what pays for what others ask of it, so nobody can have the key of the owner pay in place of the bank.

Whoever has it chooses it to pay for Wicamarades of their own. Its owner can also have it pay for what others ask of a Wicamarade they share. A Wicamarade a bank pays for answers with the models of that bank's key.

### A turn is paid as those who began it, and never falls back on another key

What a Wicamarade does for someone, the calls it makes to others included, is paid by what pays for whoever began it. When a bank cannot pay, the work stops and says so. Wica never pays with another key in its place, because nobody agreed to that.

### It ends at once

Taking the bank back, closing its link, blocking someone, removing the bank or its key, or deactivating the account of its owner, by a directory too, ends what they spend at once, a reply under way included, wherever each of them is served.

### An empty bank stops cleanly and asks its owner

The place of each call is taken as [ADR 0088](0088-each-spending-is-a-row-and-a-limit-holds-for-one-key.md) says, so a bank is never spent past its amount by calls at the same instant. When what was spent leaves no room, the work stops, the person reads why, and the owner is asked once for credit. When only replies under way hold what is left, the bank is said to be busy, and nobody is asked. One press adds it, and the work that waited goes on by itself. An agent may only propose to make a bank, share one, add credit or choose what pays, whatever it is allowed to do without asking.

### Its owner sees who spent how much, never what was written

The person who spends sees what is left for them, not what others spent.

### Whoever came by the link of a bank has Wicamarades of their own

A guest who came by the link of a bank makes Wicamarades and works with them, as long as they have a bank. They have no contact and no username, share nothing, and reach no machine, no service and no key. The daily limit of a guest holds beside the bank, and whatever wakes their Wicamarades counts in it. They cannot make an address by which something outside wakes one.

Once the bank is gone, they still read what they made, and nothing answers there any more. An account they make keeps everything, because they stay the same person. A guest who goes instead to an account they already had leaves there the Wicamarades they made as a guest, and is told so before: what a person has is kept where they are, and nothing moves a Wicamarade from one person to another.

## Consequences

Each new browser that opens the link is a new person for Wica, with a new limit of their own. Only the amount of the bank bounds what a link can cost.

Whoever pays with a bank sees no conversation, so they cannot tell what their money was used for.
