# ADR 0001 — Modular Monolith

- Status: Accepted baseline
- Date: 2026-12-07

## Context
MVP needs rapid delivery, a small operational footprint, and clear feature boundaries. Microservices would add deployment and observability complexity without a demonstrated need.

## Decision
Use one Next.js application with modular domain folders and explicit service boundaries.

## Consequences
- Simpler Vercel deployment and local development.
- Shared type system and validation.
- Requires discipline to prevent cross-domain coupling.
- Revisit only when scale or independent deployment needs are demonstrated.
