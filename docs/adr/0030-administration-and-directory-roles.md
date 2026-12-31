# 0030. Administrators come from the configuration, and a company's directory gives roles in organizations

Status: accepted, 2026-12-08. Its section "No separate token administers Wica" is replaced by [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md): the database alone names the administrators, a one-time setup token names the first one, and `WICA_ADMINS` is removed. Its sections "OIDC claims give organizations and roles" and "SCIM decides when it manages a directory" are replaced by [ADR 0081](0081-one-way-in-at-a-time-and-accounts-that-belong-to-wica.md).

## Context

A setting of the instance names its first administrators, and roles inside an organization are owner, admin, member and viewer ([ADR 0020](0020-authorization-with-fixed-roles.md)). On the branch main, a token given in `WICA_ADMIN_TOKEN` also opened the administration API, and a sign-in through OIDC could carry a person's organizations and roles in claims named by `OIDC_ORGS_CLAIM` and `OIDC_ROLES_CLAIM`. A company's directory can also manage members through SCIM ([ADR 0016](0016-authentication.md)).

## Decision

### No separate token administers Wica

Wica has no administration token. The administrators named in `WICA_ADMINS`, and the administrators they appoint, administer Wica after signing in. A script administers Wica with the API key of an administrator. The token of the branch main is removed, because it acted for nobody, so the journal could not say who did an action.

### OIDC claims give organizations and roles

When the operator names the claims, a sign-in through OIDC reads the person's organizations and roles from them. The roles owner, admin, member and viewer give the same role in Wica, and any other role gives member. An organization that Wica does not know yet is created.

### SCIM decides when it manages a directory

When SCIM manages a company's directory, SCIM decides the memberships of its people, and the claims of their sign-ins change none of them. A directory then has one source of truth, and a sign-in cannot undo what the directory removed.

## Consequences

Every administrative action is done by a person or by their API key, so it has an author. A company that signs its people in through OIDC gets its organizations and roles at their first sign-in, without an administrator creating them.
