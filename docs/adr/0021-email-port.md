# 0021. Email is sent through a port

Status: accepted, 2026-12-06

## Context

The hub sends sign-in links, verifications and notifications by email, on Cloudflare, Compose and the local hub.

## Decision

Sending email is a port. Its first adapters are SMTP, which covers most providers and self-hosting, and Cloudflare's email service. Other providers are new adapters of the same port.

## Consequences

Until an operator sets an adapter, the hub offers no email sign-in and no email channel.
