# Exam Corrector

<img src="/manus-storage/exam-corrector-logo_b665747e.png" alt="Exam Corrector logo" width="104" />

**Exam Corrector** is a responsive teacher assessment workspace for privately storing assessment media, defining an auditable rubric, preparing AI-assisted evaluations, and approving final results. Its production architecture is designed around **Supabase Auth and Storage** for account-scoped access and files, plus a server-only **Google Gemini** multimodal evaluator for PDF, image, and video submissions. The teacher remains the final authority for every released score.

> **AI-generated scoring is a draft for teacher review, not an autonomous final grade.** Every result must be checked against the original source material and the institution’s marking policy before approval.

## Production Status

The repository now contains the full **production integration code path**, a Supabase migration with Row Level Security (RLS) policies, a signed private-upload workflow, a Gemini File API lifecycle, structured scoring contracts, teacher-approval records, and local synthetic test doubles. The owner must activate the live path by adding valid Supabase and Gemini environment values; no credential is committed here.

| Capability | Production implementation | Activation condition |
| --- | --- | --- |
| Teacher identity | Supabase Auth email/password and magic-link entry points; server-side access-token validation. | Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, plus server-side Supabase values. |
| Assessment isolation | Account-owned assessments, rubrics, students, media, jobs, approvals, and audits protected by RLS. [1] | Apply `supabase/migrations/20260828_production_assessments.sql`. |
| Media storage | Private Supabase Storage paths, signed upload intents, short-lived signed previews, MIME/type/size validation. [2] | Create the private `assessment-media` bucket through the migration. |
| Supported media | PDFs, JPG, PNG, WEBP, HEIC, MP4, WEBM, and MOV. Production signed uploads permit up to 50 MB PDFs, 20 MB images, and 100 MB videos. | Owner configuration and provider quota. |
| Correction policies | **Strict**, **Normal**, and **Partial Credit** implemented in rubric instructions and active UI controls. | No external configuration required. |
| Gemini evaluation | Server-side File API upload, processing-readiness polling, multimodal file references, and schema-validated JSON response. [3] [4] | Configure `GEMINI_API_KEY` and `GEMINI_MODEL`. |
| Teacher review | Criterion evidence, scores, confidence, review-required status, final approval, and audit records. | Requires configured Supabase database. |

## Workflow

```mermaid
flowchart LR
    A[Supabase teacher sign-in] --> B[Create assessment]
    B --> C[Set Strict, Normal, or Partial Credit]
    C --> D[Author rubric criteria]
    D --> E[Private Supabase media upload]
    E --> F[Gemini file ingestion and readiness]
    F --> G[Structured criterion-level draft evaluation]
    G --> H[Teacher source review and adjustment]
    H --> I[Teacher approval and audit record]
```

The application should only queue an evaluation after an assessment has a rubric, an ingested question source, and a matching student submission that Gemini has marked ready. Gemini’s file workflow can return a pending processing state, especially for video; the server surfaces that condition rather than fabricating a score. [3] [4]

## Teacher Correction Modes

| Mode | Scoring posture |
| --- | --- |
| **Strict** | Award marks only when the source contains explicit, verifiable rubric evidence. Do not infer missing method steps, terminology, or conclusions. |
| **Normal** | Award marks for a substantively correct method and conclusion, with reasonable tolerance for non-essential notation, arithmetic, or presentation defects. |
| **Partial Credit** | Award marks proportionally for each observed concept or method step. Explain partial awards and identify the evidence missing for full credit. |

Every rubric item records its label, maximum marks, required evidence, accepted alternatives, and deductions. Gemini returns criterion-level evidence and source references for the teacher to inspect; the final approval action records any teacher-confirmed score in the audit history.

## Owner Activation

The application intentionally starts in a safe unconfigured state. Add the following values through secure project settings only. Do not put them in a committed `.env` file, browser JavaScript bundle, issue, pull request, or README.

| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Browser-safe | Supabase project URL for authenticated client operations. |
| `VITE_SUPABASE_ANON_KEY` | Browser-safe | Supabase anon/publishable key used by Supabase Auth and signed client uploads. |
| `SUPABASE_URL` | Server-only | Supabase project URL used by secure server procedures. |
| `SUPABASE_ANON_KEY` | Server-only | Validation contract parity; never use instead of the service-role key for server administration. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Private upload intent generation, signed previews, and service-controlled operations. Never expose to the browser. |
| `GEMINI_API_KEY` | **Server-only** | Google Gemini API key for media ingestion and structured evaluation. |
| `GEMINI_MODEL` | Server-only | Owner-approved Gemini multimodal model that supports file input and structured JSON responses. |

Apply the supplied Supabase migration only to the owner-selected Supabase project. It creates the database schema, enables RLS on every production record, provisions the private bucket, and defines account-scoped policies. Supabase Storage access is controlled through policies on `storage.objects`; private files should be accessed through short-lived signed URLs rather than public bucket access. [2]

## Local Synthetic Tests

No live credential was used to create this implementation. The test suite uses an explicitly local synthetic storage gateway and Gemini-response transport to validate file classification, correction-policy instructions, Gemini File API request handling, readiness states, structured evaluation parsing, and review-required output. The local test identity appears only in development mode and does not authorize a production Supabase user.

```bash
pnpm install
pnpm test
pnpm check
pnpm build
```

The development experience requires neither a real assessment nor a live API key. It cannot prove provider credentials, RLS enforcement in the owner’s project, Gemini quotas, handling of real handwriting, or media-processing quality. After activation, verify those items with non-sensitive synthetic PDF, image, and short video fixtures before processing real student material.

## Architecture

| Location | Responsibility |
| --- | --- |
| `client/src/contexts/TeacherAuthContext.tsx` | Supabase Auth client boundary, token forwarding, magic link/password entry, and development-only test identity. |
| `client/src/pages/ProductionAssessmentWorkspace.tsx` | Authenticated assessment, rubric, private-media, queue, ingestion, and teacher-approval UI. |
| `server/production/config.ts` | Server-only integration configuration validation with an explicit local-test mode. |
| `server/production/supabase.ts` | Supabase user verification, signed upload intents, and signed private previews. |
| `server/production/media.ts` | Allowed-format, size, ownership, and private-path validation. |
| `server/production/correction.ts` | Strict, Normal, and Partial Credit policy construction. |
| `server/production/gemini.ts` | Gemini File API upload/readiness workflow and structured multimodal scoring request. |
| `server/production/repository.ts` | Account-scoped repository methods, job lifecycle, result persistence, approvals, and audit entries. |
| `supabase/migrations/20260828_production_assessments.sql` | Supabase Postgres data model, RLS policies, and private bucket policy. |

## Operating Limits and Review Requirements

Gemini can process PDF documents, images, and videos, but provider-specific file limits, processing time, retention, and quota can change. The current code makes application-side limits explicit and requires the owner to confirm their selected model and project capacity. Gemini document processing supports PDFs and structured extraction; video processing is asynchronous and media must reach an active/ready state before evaluation. [3] [4]

The application sets a `reviewRequired` flag for structured output and treats unknown, failed, unreadable, or timed-out source evidence as a teacher-review condition. It does not silently replace an unavailable Gemini result with a made-up grade. Institutional rules for student-data retention, consent, model use, and export must be reviewed by the deploying organization.

## GitHub Delivery

The implementation is maintained on [`feature/exam-corrector-prototype`](https://github.com/gayathiri06sridhar/exam_corrector/tree/feature/exam-corrector-prototype). Commits use the requested author identity and exclude credentials. See [`todo.md`](todo.md) for the incremental implementation tracker.

## License

This project is released under the [MIT License](LICENSE).

## References

[1]: https://supabase.com/docs/guides/database/postgres/row-level-security "Supabase Row Level Security"
[2]: https://supabase.com/docs/guides/storage/security/access-control "Supabase Storage Access Control"
[3]: https://ai.google.dev/gemini-api/docs/document-processing "Gemini API document processing"
[4]: https://ai.google.dev/gemini-api/docs/video-understanding "Gemini API video understanding"
