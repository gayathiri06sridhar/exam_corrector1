# Production Activation Checklist

The owner must complete this checklist before live teacher accounts, private student media, or Gemini evaluation are enabled. No credential or real student file should be entered into the local synthetic-test workflow.

| Step | Owner action | Verification |
| --- | --- | --- |
| 1 | Create or select the Supabase project that will hold assessment data. | Record the project URL outside source control. |
| 2 | Configure Supabase Auth email/password and/or magic-link provider, including the correct application redirect URL. | A test teacher can authenticate and return to the application. |
| 3 | Add browser-safe `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and server-only `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. | The application integration-status endpoint reports ready without displaying any secret. |
| 4 | Apply `supabase/migrations/20260828_production_assessments.sql`. | Tables, RLS policies, `assessment-media` private bucket, and bucket policy appear in Supabase. |
| 5 | Create a Gemini API key and select a verified file-capable, structured-output model. Add `GEMINI_API_KEY` and `GEMINI_MODEL` as server-only settings. | A synthetic PDF, image, and short video each reach Gemini’s ready state. |
| 6 | Test with synthetic content belonging to two separate teacher accounts. | Cross-account database, signed-preview, and storage access are denied by RLS. |
| 7 | Review written institutional policies for student data, retention, teacher approval, and exports. | An accountable owner approves the operating policy. |

> The service-role key and Gemini key must remain server-only. A browser bundle, client-side environment variable, error message, log, screenshot, or Git commit must never reveal either value.

The Gemini File API can process uploaded documents and videos asynchronously. The application must wait for a ready state before generating a structured score; a failure or timeout is an explicit review/retry state, not a grade. [1] [2]

## Post-Activation Smoke Test

Log in as a dedicated test teacher, create a mathematics assessment, select **Normal** mode, save at least one rubric criterion, upload a synthetic question PDF and synthetic answer image, ingest both, run an evaluation, review the criterion evidence, adjust a score if required, and approve the outcome. Repeat with a synthetic short video and confirm that it stays in processing until the provider marks it ready.

## References

[1]: https://ai.google.dev/gemini-api/docs/document-processing "Gemini API document processing"
[2]: https://ai.google.dev/gemini-api/docs/video-understanding "Gemini API video understanding"
