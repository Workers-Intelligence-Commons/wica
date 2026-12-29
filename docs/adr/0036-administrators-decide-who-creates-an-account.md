# 0036. The administrators decide who creates an account, and the first person of a fresh Wica administers it

Status: enforced, 2026-12-09, by tests that hold the three ways an account comes to exist, the administrators' list of accounts and the password they set, and by the conformance suite of the store that holds the sign-up mode; except the settings page of the administrators, which the code follows and no check holds. It adds to the section "No separate token administers Wica" of [ADR 0030](0030-administration-and-directory-roles.md). Its section "The first person of a fresh instance becomes its administrator" is replaced by [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), where a one-time setup token names the first administrator. What its section "An administrator setting says who creates an account" says of the confirmation of an address and of the providers, and its section "A company's directory decides for its own people", are replaced by [ADR 0081](0081-one-way-in-at-a-time-and-accounts-that-belong-to-wica.md). [ADR 0097](0097-a-guest-asks-for-an-account-and-an-administrator-answers.md) adds to the first of these sections that a guest may ask an administrator for an account.

## Context

Before this record, anyone who reached a self-hosted Wica could create an account, through Wica's own accounts or through a first sign-in with a provider such as GitHub or Google. When the instance sends email, Wica's own accounts must confirm their address first, but a confirmed address still belongs to anyone. Each account then uses the instance's model access and storage ([ADR 0022](0022-bring-your-own-model-access.md)).

No record said who may create an account. [ADR 0016](0016-authentication.md) says how people sign in, and [ADR 0030](0030-administration-and-directory-roles.md) says that the administrators are those `WICA_ADMINS` names and those they appoint. `WICA_ADMINS` names identities as `<method>:<subject>`, and the subject of an account of Wica's own accounts exists only once the account is created, so an operator who uses only Wica's own accounts could not name the first administrator before creating it.

The owner decided that on a self-hosted server, the administrator decides who may create an account.

## Decision

### An administrator setting says who creates an account

The instance's administrators choose one of two modes in the settings of the accounts:

- **open**: anyone who reaches the instance creates an account;
- **invitation**: only an email address an administrator invited creates an account, and each invitation serves once. When the instance sends email, Wica's own accounts still confirm the address before the account signs in, so an invitation also needs the invited person's mailbox. Without email, whoever first creates an account with the invited address gets it.

The rule applies wherever Wica would create a new person: when Wica's own accounts create an account with an email and a password or with a sign-in link, and at the first sign-in through a provider, whose confirmed address is checked against the invitations. Wica's own accounts check it before they create anything, so a refused address leaves no account behind. A refused first sign-in goes back to the sign-in page, which says: "This Wica creates accounts on invitation. Ask its administrator to invite your address."

### A company's directory decides for its own people

A method that signs people in from a company's directory, which is SAML, LDAP, or any method whose people SCIM provisions, is outside the rule. The company's directory already decides who has an account there, and SCIM removes people from it ([ADR 0030](0030-administration-and-directory-roles.md)), so a second list in Wica would only disagree with it.

### A fresh instance creates accounts on invitation

A fresh instance starts in the invitation mode. A self-hosted Wica is often reachable from the Internet, and an open sign-up would let strangers spend its model access and fill its storage before its administrator even looked. An instance that already had people when this setting arrived keeps the open sign-up it had, so that its update changes nothing for them.

### The first person of a fresh instance becomes its administrator

When `WICA_ADMINS` names nobody and the instance has no person yet, the first person who creates an account gets in whatever the mode, and becomes an administrator of the instance. They then invite the others or open the sign-up. This adds to [ADR 0030](0030-administration-and-directory-roles.md), whose administrators were only those `WICA_ADMINS` names and those they appoint.

The identities `WICA_ADMINS` names always get an account, whatever the mode. When it names someone, nobody becomes an administrator by being first.

The single-person mode of the local server ([ADR 0003](0003-wica-for-a-single-person.md)) has no sign-in, so none of this applies to it.

## Consequences

A fresh instance is closed to strangers from its first start, and its operator needs no setting to administer it: they create the first account.

On a fresh instance reachable from the Internet, whoever creates the first account becomes its administrator, so an operator who cannot create it at once should name their identity in `WICA_ADMINS`, which turns the first-person rule off. Two first accounts created at the same instant may both become administrators.

An operator whose people sign in through a provider such as an OIDC server of their company, without SCIM, must open the sign-up or invite each address, since Wica cannot tell such a provider from a public one.

The rule and the invitations are stored in both storage adapters, Postgres and SQLite (D1 included), behind the authentication module's `SignUpStore` port.
