# Recovered Exam Corrector Feature Specification

This specification was recovered from the pre-reset repository snapshot at commit `a301312` and its preceding React implementation commits.

## Current Rebuild Status

The recovered workflow has been rebuilt as a responsive full-stack prototype. Simulated teacher sessions, protected client routes, server-persisted workflow metadata, managed file storage, exact strictness settings, readiness-gated student intake, deterministic evaluation, structured LLM evaluation plumbing, and result review are implemented. Real OCR, camera capture, production authentication, sending results, and exporting PDFs remain intentionally out of scope for this version; the README documents each limitation in detail.

## Product concept

Exam Corrector is a web-based platform for teachers to evaluate examination papers with AI assistance. The intended flow is: provide a question paper, capture or upload student answer sheets, extract text using OCR, compare answers with the question context and marking criteria using an LLM-assisted evaluator, assign marks, and present results for teacher review.

## Recovered screens and routes

| Route | Purpose |
| --- | --- |
| `/` | Simulated teacher login. Any email is accepted, with a fallback teacher account, and the session is persisted in local storage. |
| `/dashboard` | Authenticated landing page with pending-evaluation, completed-today, and average-accuracy cards; quick actions; and recent activity. |
| `/upload-question` | Question-paper setup. Provides a file picker/dropzone, subject name, and Easy/Medium/Strict evaluation setting. Save and Continue stores metadata and opens the answer-sheet queue. |
| `/upload-answers` | Student answer-sheet intake. Adds students by name and roll number, shows a queue, offers camera/upload controls, removes students, and starts evaluation when the queue is non-empty. |
| `/evaluate` | Mock processing screen. Iterates through students, displays per-student and overall progress, and stages OCR, semantic analysis, and final-score generation. |
| `/results` | Results review. Shows average score, pass percentage, total students, expandable student rows, feedback observations, and placeholder actions for downloading a full evaluation PDF, sending to a student, and downloading all results. |

## Data model recovered from the original context

The persisted `examData` object contains `subject`, `strictness`, `questionPaper`, `students`, and `evaluatedAt`. Each queued student contains `name`, `roll`, `id`, `status`, and `files`. Completed students additionally contain `score` and `feedback`.

## Original behavior to preserve or improve

The original prototype used local storage for session and exam state. The evaluation screen simulated progress in 5% increments and generated mock scores based on strictness: Easy added a small leniency adjustment, Medium used balanced feedback, and Strict applied a penalty and stricter observations. Scores were clamped to 0–100 and students were marked completed. Results used a 40% pass threshold.

The original code included mocked file selection, mocked camera/upload controls, hardcoded activity text, and placeholder export/share buttons. These should be rebuilt as explicit prototype interactions first, with clear UI state and user feedback, before any real OCR, LLM, camera, file-storage, authentication, or PDF integrations are introduced.

## Incremental implementation order

1. Application foundation, design system, routing, and local persistence.
2. Login and authenticated application shell.
3. Dashboard metrics, quick actions, and recent activity.
4. Question-paper upload and evaluation-settings workflow.
5. Student queue management and answer-sheet file/camera interaction states.
6. Evaluation progress simulation with deterministic mock results.
7. Results summaries, expandable feedback, export/share prototype actions, and reset/new-exam flow.
8. README update, validation, and one commit plus push for each completed feature.
