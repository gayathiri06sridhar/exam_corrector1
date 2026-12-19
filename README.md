# Exam Corrector

AI-assisted exam grading for teachers. Upload a question paper and your students' answer sheets (scanned PDFs or phone photos). Exam Corrector scores every answer against your rubric with Google Gemini, quotes the evidence it used, and flags anything it's unsure of. You review each result beside the original sheet, adjust marks, and approve. Nothing is final until you approve it.

## Features

- **Exams and rubrics.** Define criteria with maximum marks and marking guidance, or have the AI draft a rubric from the question paper.
- **Three marking modes.** Strict (explicit evidence only), Normal (tolerates minor slips), and Partial credit (proportional marks for each step shown).
- **Answer-sheet intake.** Add students one at a time or paste a class list from a spreadsheet. Upload multi-page sheets per student, or bulk-upload a folder: files named with a roll number (`07_p1.jpg`) or a student name (`Asha Kumar.pdf`) are matched automatically.
- **Batch AI grading.** Marks per criterion with quoted evidence, feedback, a confidence score and review flags such as illegible pages.
- **Teacher review.** The sheet viewer sits beside editable marks, with quick-mark buttons, overall feedback and a teacher comment. Approve & next moves to the next unreviewed student; approved results are locked until reopened.
- **Manual grading.** Works without an AI key, and for any student.
- **Analytics.** Class average, median, range, pass rate, standard deviation, score distribution, and average score per question to show where the class struggled.
- **Output.** CSV export for your gradebook, plus printable per-student reports (or a whole class) that save to PDF.
- **Accounts and audit.** Email/password accounts with each teacher's exams kept private, and an activity log for every exam.
- Dark mode, responsive layout, and a duplicate-exam option to reuse a rubric next term.

## Quick start

Requires **Node.js 22.13+** (it uses Node's built-in SQLite) and pnpm.

```bash
pnpm install
cp .env.example .env      # add GEMINI_API_KEY and SESSION_SECRET
pnpm dev                  # http://localhost:3000
```

Create an account on the landing page and you're in.

### Production

```bash
pnpm build
pnpm start
```

Or with Docker:

```bash
docker build -t exam-corrector .
docker run -p 3000:3000 -v exam-data:/data \
  -e GEMINI_API_KEY=... -e SESSION_SECRET=... exam-corrector
```

All data (SQLite database plus uploaded files) lives in `DATA_DIR`. Back up that folder.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | (empty) | Enables AI grading and rubric drafting. Get one at [Google AI Studio](https://aistudio.google.com/apikey). |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Any Gemini model that accepts PDFs and images. |
| `GEMINI_BASE_URL` | Google's endpoint | Override for a proxy or gateway. |
| `SESSION_SECRET` | random per start | Signs login cookies. Set it, or everyone is logged out on restart. |
| `PORT` | `3000` | HTTP port. |
| `DATA_DIR` | `./data` | Database and uploads. |
| `ALLOW_SIGNUP` | `true` | Set to `false` once your teachers have accounts. |
| `SECURE_COOKIES` | `false` | Set to `true` behind HTTPS. |

## How grading works

For each student, the server sends Gemini the rubric (with criterion ids), the marking-mode instructions, the question paper, the answer key, and every page of the student's sheet. Gemini must return JSON matching a fixed schema. The server then clamps each mark to the range 0 to the criterion maximum, rounds to half marks, and recomputes totals itself, so a model mistake can never produce an impossible score. Small uploads are sent inline; larger ones go through the Gemini File API. Rate-limit and server errors are retried with backoff.

If grading fails (no sheet, model error, AI not configured), the student is marked **Failed** with the reason. The app never invents a score.

## Development

```bash
pnpm test     # unit tests and API integration tests (in-memory DB, fake Gemini)
pnpm check    # TypeScript
pnpm build
```

| Path | Contents |
| --- | --- |
| `server/` | Express, tRPC API (`routers.ts`), SQLite store (`db.ts`), Gemini client (`gemini.ts`), auth, file storage |
| `shared/grading.ts` | Domain logic shared by client and server: schemas, score normalisation, grades, statistics, CSV, filename matching |
| `client/src/` | React 19, Vite, Tailwind 4, shadcn/ui. Pages are in `pages/`, exam tabs in `components/exam/` |

## License

MIT
