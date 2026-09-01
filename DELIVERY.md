# Delivery Manifest

This source package contains the active full-stack **Exam Corrector** application after the unrelated standalone Vite project introduced by the remote-main merge was removed. The active application entry points are `client/`, `server/`, `shared/`, `drizzle/`, and `supabase/`.

## Validation Record

The following commands completed successfully in the packaged source tree on **28 August 2026**.

| Command | Result | Coverage |
| --- | --- | --- |
| `pnpm test` | Passed: 5 files, 20 tests | Correction policies, synthetic media validation, bearer-token guard, private paths, Gemini File API request/ready states, rubric-bound result validation, job transitions, teacher adjustment, approval, and audit persistence contracts. |
| `pnpm check` | Passed | TypeScript static checking. |
| `pnpm build` | Passed | Vite client build and server bundle. |
| `git diff --check` | Passed | No whitespace errors in the final changes. |
| Tracked-source secret pattern scan | Passed | No GitHub personal access token, Gemini API key pattern, or common `sk-` secret pattern found in tracked source. |

> One legacy evaluation test deliberately emits a fallback-service warning while confirming the safe fallback behavior. It passes and does not contact an external model.

## Archive Contents

| Included | Excluded |
| --- | --- |
| Application source, package manifests, lockfile, database/migration definitions, Supabase production migration, tests, documentation, and configuration files needed to install and build. | `node_modules`, generated `dist`, `.git`, development logs, local test artifacts, editor caches, and any `.env` file. |

## Live-Provider Boundary

The ZIP contains **integration code, not live provider credentials**. Synthetic tests validate the no-credential code paths. The owner must use `docs/production-activation.md` to configure Supabase Auth, apply the supplied Postgres/RLS migration, configure private storage, and add server-only Gemini credentials before a real PDF, image, or video assessment can be uploaded or evaluated.

Teacher approval is a required final step. Gemini scores are persisted as draft review evidence; they must not be presented as autonomous final grades.

## Install and Run

```bash
pnpm install
pnpm test
pnpm check
pnpm build
pnpm dev
```

See [`README.md`](README.md) for architecture and limits, and [`docs/production-activation.md`](docs/production-activation.md) for the owner-side activation checklist.
