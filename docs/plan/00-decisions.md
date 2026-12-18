# 00 · Decision log

Every decision that needs a human is recorded here. **Decided** items are binding for the whole plan.
**Open** items must be answered by the owner before the dependent work starts. Agents and reviewers
must never resolve an Open item on their own; they add it to the Open list with options and a recommendation.

## Decided

| ID | Decision | Date | Notes |
|---|---|---|---|
| D-001 | Product name: **Dawwen (دوّن)**, "write it down". | 2026-12-18 | Chosen after a web check; Hader/Mofakra/Fakkarni had conflicts. Trademark/domain checks still to do (see O-list). |
| D-002 | Audience: **owner first, SaaS later.** Single user at launch, but the data model, auth and APIs are multi-tenant from day one. No billing in scope. | 2026-12-18 | Every table carries `tenant_id`; no global singletons. |
| D-003 | App stack: **TypeScript monorepo** (pnpm + Turborepo). **Expo / React Native** for iOS, Android and web. **Tauri** wraps the web build for Windows, macOS and Linux. | 2026-12-18 | Matches owner's other projects (cartsync, aether-council). |
| D-004 | Backend: **self-hosted**. Hono API on Node, **Postgres + Drizzle**, a **local-first sync engine** (engine choice is an engineering decision, see 02-architecture), **S3-compatible object storage** for audio. | 2026-12-18 | |
| D-005 | AI: **OpenRouter** for all LLM / agent tasks, with a **per-task, configurable model registry**. Speech-to-text and text-to-speech go through a **pluggable provider interface**: OpenRouter audio-capable models where good enough, dedicated speech providers as configurable alternatives. Defaults are picked by an Egyptian-Arabic eval set, not by guesswork. | 2026-12-18 | |
| D-006 | Repository: **public**, `github.com/toctive-com/dawwen`, license **AGPL-3.0-only**. | 2026-12-18 | No secrets in the repo, ever. |
| D-007 | UI languages: **Arabic (RTL) + English (LTR)**, switchable at runtime, both first-class from day one. Voice input is Egyptian Arabic, with code-switching (English words) and Franco-Arabic understood. | 2026-12-18 | |
| D-008 | WhatsApp: **both adapters, configurable.** Official **WhatsApp Business Cloud API** is the default; an optional **unofficial bridge (Baileys-style)** adapter exists for personal self-hosting, off by default, with a clear terms-of-service warning. | 2026-12-18 | |
| D-009 | Hosting: **one VPS running Docker Compose**, Caddy for TLS. Designed so services can be split later. | 2026-12-18 | |
| D-010 | Scope: **all features** from the ideas list are in the plan (see 04-features). Delivery is phased by milestones. | 2026-12-18 | |

## Open (needs the owner)

_None yet. Reviewers add items here in the format below._

<!--
| O-xxx | Question | Options | Recommendation | Blocks |
-->
