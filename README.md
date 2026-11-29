# Log Explainer

**Turns a stack trace your team would otherwise skim past into a plain-language explanation of what broke, why, and what to do about it — automatically, the first time it happens.**

## The problem

Small teams don't have the headcount to stare at logs. An error fires, it scrolls past in a sea of repeats, and nobody reads the stack trace closely until a customer complains. Log Explainer sits in front of that noise: it collapses repeat occurrences of the same bug down to one notification, and uses an LLM to turn the raw error into a summary, root cause, and suggested fix an on-call engineer can act on in seconds — without a log aggregation platform or on-call rotation tooling.

## How it works

1. The application `POST`s an error event (type, message, stack trace) to `/ingest`. The endpoint responds `202 Accepted` immediately — ingestion never blocks on explanation.
2. The event is **fingerprinted**: a normalized, hashed signature of error type + message template + top stack frame, with variable data (timestamps, UUIDs, line numbers, memory addresses) stripped out. The **novelty gate** checks whether this fingerprint has been seen before.
3. If the fingerprint is new, background work (via Vercel's `waitUntil`, after the response has already gone out) calls **Claude Haiku** to generate a structured explanation: a plain-language summary, likely root cause, suggested fix, and severity. Repeat occurrences of a known fingerprint skip this step entirely — the LLM is only called once per distinct bug.
4. The explanation is persisted and pushed to an outgoing **webhook** (e.g. a Slack channel), so the team hears about a new bug once, in plain English, instead of combing through raw logs.

```text
POST /ingest ──202──> client
      │
      ▼
 fingerprint + novelty gate ──(seen before)──> done, no LLM call
      │
   (new)
      ▼
 Claude Haiku explain  ──>  persist explanation  ──>  webhook notify
```

See `GLOSSARY.md` for the domain vocabulary (**error event**, **fingerprint**) used throughout the code and docs.

## Key design decisions

- **[ADR-0001: Serverless on Vercel with Neon Postgres](docs/adr/0001-serverless-on-vercel-with-neon-postgres.md)** — why there's no persistent filesystem, no separate worker/queue, and why ingestion acks immediately and does its work in a `waitUntil` background hook instead of blocking the request.
- **Fingerprinting over free-text matching** — the fingerprint strips variable data (timestamps, UUIDs, line numbers, memory addresses) so the *same* bug dedupes across repeats and across `staging`/`prod`, while genuinely different bugs with a superficially similar error type stay separate. See [`src/fingerprint/compute-fingerprint.ts`](src/fingerprint/compute-fingerprint.ts).
- **LLM only on the novel path** — Claude Haiku is called once per new fingerprint, never per raw event, keeping both latency and spend proportional to distinct bugs rather than log volume.

## A real explanation

This is an actual Claude Haiku explanation generated for one of the harness's labeled fixtures — a `TypeError` thrown when `renderProfile` reads `user.email` off an unloaded user record:

```json
{
  "summary": "TypeError occurs when attempting to read the 'email' property from an undefined object in the profile rendering function. The code tries to access a property on a value that hasn't been initialized or was not returned as expected.",
  "rootCause": "The user object or profile data being passed to the renderProfile function is undefined. This likely occurs because either: (1) the user data was not fetched or loaded before rendering, (2) the request handler didn't properly populate the user object before calling renderProfile, or (3) there's missing null/undefined validation in the request pipeline.",
  "suggestedFix": "Add defensive checks before accessing the email property. In profile.js line 42, add a guard clause such as: `if (!user || !user.email) { return handleMissingUser(); }` or use optional chaining: `user?.email`. Additionally, verify in server.js around line 88 that user data is properly loaded and attached to the request object before calling renderProfile.",
  "severity": "high"
}
```

## Proof it works, not just that it runs

The integration suite proves the plumbing works against fakes. A separate, on-demand **eval harness** (`npm run eval`, see issue tracker for the originating spec) proves the two LLM-adjacent decisions actually hold up against realistic, labeled error events:

| Metric | Result |
| --- | --- |
| Fixtures | 14 (7 distinct bugs, 7 novel after dedup) |
| Fingerprint precision | 1.00 |
| Fingerprint recall | 1.00 |
| False merges (distinct bugs wrongly collapsed) | 0 |
| Missed dedups (repeats wrongly treated as new) | 0 |
| Average explanation quality (LLM-as-judge, 1–5 vs. labeled root cause) | 3.86 / 5 |

Fixtures deliberately include the hard cases: varying timestamps/UUIDs/line numbers/memory addresses within a repeat, the same bug across `staging` and `prod`, stackless errors, and bugs with a superficially similar error type but a genuinely different root cause (to catch false merges). `npm run eval` makes real, billed Anthropic calls and is developer-invoked only — it never runs in CI or gates a merge.

Separately, **23 automated tests** across 6 suites run on every pull request and every push to `main` via GitHub Actions (`.github/workflows/ci.yml`): typecheck, lint, and the Jest suite — against a real, ephemeral Postgres service container, not an in-memory fake.

## Running it locally

```sh
npm install
npm test
```

Or use the setup wizard, which walks through getting a Neon pooled `DATABASE_URL`, an `ANTHROPIC_API_KEY`, and (optionally) a notification webhook URL:

```sh
./scripts/setup.sh
```

### Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Neon's **pooled** Postgres connection string (host contains `-pooler`), per ADR-0001. Placeholder: `postgresql://user:password@ep-example-pooler.region.aws.neon.tech/dbname?sslmode=require` |
| `ANTHROPIC_API_KEY` | Yes | Used by the explainer (and the eval harness's judge) to call Claude. Placeholder: `sk-ant-<your-key>` |
| `ANTHROPIC_MODEL` | No | Defaults to `claude-haiku-4-5-20251001` if unset. |
| `NOTIFICATION_WEBHOOK_URL` | No | Outgoing webhook (e.g. a Slack/Discord incoming webhook URL) notified when a novel error is explained. Notification is skipped if unset. Placeholder: `https://hooks.example.com/services/<placeholder>` |

### npm scripts

| Script | What it does |
| --- | --- |
| `npm run build` | Compiles with `nest build`. |
| `npm run start` / `npm run start:dev` | Runs the app (the latter with `--watch`). |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | ESLint over `src`, `test`, `api`, `eval`. |
| `npm test` | Runs the Jest suite (integration specs against a real Postgres, plus unit specs). |
| `npm run eval` | Runs the on-demand eval harness described above. Makes real, billed Anthropic calls — not part of CI. |

## Live deployment

`https://log-explainer.vercel.app` — deployed on Vercel per ADR-0001.

## Tech stack

- **NestJS** (TypeScript) — HTTP API and dependency injection
- **Neon** (serverless Postgres) — fingerprint and explanation persistence, pooled connections
- **Vercel** — serverless deployment, `waitUntil` for background work
- **Anthropic Claude Haiku** — structured error explanation via tool use
- **Jest + Supertest** — integration tests driven through the HTTP seam, against a real database
- **GitHub Actions** — CI (typecheck, lint, test) on every PR and push to `main`
