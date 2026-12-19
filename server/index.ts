import { ENV } from "./env";
import express, { type Request, type Response, type NextFunction } from "express";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { csvEscape, letterGrade, MAX_FILE_BYTES, percent, SUPPORTED_MIME_TYPES, type FileKind } from "@shared/grading";
import { readSessionUserId } from "./auth";
import { Store } from "./db";
import { GeminiClient } from "./gemini";
import { appRouter, createContextFactory } from "./routers";
import { resolveUpload, saveUpload } from "./storage";

const isDev = process.argv.includes("--dev");
const store = new Store(ENV.databaseFile);
store.resetStuckGrading();
const gemini = new GeminiClient({ apiKey: ENV.geminiApiKey, model: ENV.geminiModel, baseUrl: ENV.geminiBaseUrl });

const app = express();
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  next();
});

async function requireUser(req: Request, res: Response) {
  const id = await readSessionUserId(req);
  const user = id ? store.getUser(id) : null;
  if (!user) res.status(401).json({ error: "Please sign in." });
  return user;
}

function ownedExam(examId: string, userId: string) {
  const exam = store.getExam(examId);
  return exam && exam.userId === userId ? exam : null;
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, ai: gemini.configured });
});

// Upload one file as the raw request body. Metadata travels in the query string.
app.post(
  "/api/upload",
  express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
  async (req, res, next) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const examId = String(req.query.examId ?? "");
      const kind = String(req.query.kind ?? "") as FileKind;
      const studentId = req.query.studentId ? String(req.query.studentId) : null;
      const name = String(req.query.name ?? "upload").slice(0, 200);
      const mimeType = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();

      if (!ownedExam(examId, user.id)) return void res.status(404).json({ error: "Exam not found." });
      if (!["question", "key", "answer"].includes(kind)) return void res.status(400).json({ error: "Unknown file kind." });
      if (kind === "answer") {
        const student = studentId ? store.getStudent(studentId) : null;
        if (!student || student.examId !== examId) return void res.status(400).json({ error: "Answer sheets must belong to a student in this exam." });
      }
      if (!(SUPPORTED_MIME_TYPES as readonly string[]).includes(mimeType)) {
        return void res.status(415).json({ error: "Use a PDF or an image (JPG, PNG, WEBP, HEIC)." });
      }
      const bytes = req.body as Buffer;
      if (!Buffer.isBuffer(bytes) || bytes.length === 0) return void res.status(400).json({ error: "The file is empty." });

      const storagePath = await saveUpload(examId, bytes, mimeType);
      const file = store.addFile({ examId, studentId: kind === "answer" ? studentId : null, kind, originalName: name, mimeType, byteSize: bytes.length, storagePath });
      if (kind === "answer" && studentId) {
        const ev = store.getEvaluation(studentId);
        if (ev && ev.status === "failed") store.setEvaluationStatus(studentId, "pending");
      }
      const { storagePath: _p, ...publicFile } = file;
      res.json(publicFile);
    } catch (e) {
      next(e);
    }
  },
);

app.get("/api/files/:id", async (req, res, next) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const file = store.getFile(req.params.id);
    if (!file || !ownedExam(file.examId, user.id)) return void res.status(404).end();
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(file.originalName)}"`);
    fs.createReadStream(resolveUpload(file.storagePath)).on("error", next).pipe(res);
  } catch (e) {
    next(e);
  }
});

app.get("/api/exams/:id/export.csv", async (req, res) => {
  const user = await requireUser(req, res);
  if (!user) return;
  const exam = ownedExam(req.params.id, user.id);
  if (!exam) return void res.status(404).end();
  const criteria = store.listCriteria(exam.id);
  const evals = new Map(store.listEvaluations(exam.id).map(e => [e.studentId, e]));
  const header = ["Roll number", "Name", "Status", ...criteria.map(c => `${c.label} (/${c.maxMarks})`), "Total", "Max", "Percent", "Grade", "Feedback", "Teacher comment"];
  const rows = store.listStudents(exam.id).map(s => {
    const e = evals.get(s.id);
    const done = e && (e.status === "graded" || e.status === "approved");
    const pct = done ? percent(e.total, e.maxTotal) : null;
    return [
      s.rollNumber, s.name, e?.status ?? "pending",
      ...criteria.map(c => (done ? (e.scores.find(x => x.criterionId === c.id)?.awarded ?? 0) : "")),
      done ? e.total : "", done ? e.maxTotal : "", pct ?? "", pct == null ? "" : letterGrade(pct, exam.passMark),
      done ? e.overallFeedback : "", e?.teacherComment ?? "",
    ];
  });
  const csv = "\ufeff" + [header, ...rows].map(r => r.map(csvEscape).join(",")).join("\r\n");
  const safe = exam.title.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-|-$/g, "") || "exam";
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${safe}-results.csv"`);
  res.send(csv);
});

app.use(
  "/api/trpc",
  express.json({ limit: "2mb" }),
  createExpressMiddleware({ router: appRouter, createContext: createContextFactory({ store, gemini, allowSignup: ENV.allowSignup }) }),
);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

const server = createServer(app);

if (isDev) {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({ server: { middlewareMode: true, hmr: { server } }, appType: "spa" });
  app.use(vite.middlewares);
} else {
  const publicDir = path.resolve(import.meta.dirname, "public");
  app.use(express.static(publicDir, { index: false, maxAge: "1h" }));
  app.get("*", (_req, res) => res.sendFile(path.join(publicDir, "index.html")));
}

app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  if (err.type === "entity.too.large") return void res.status(413).json({ error: `Files must be under ${MAX_FILE_BYTES / 1024 / 1024} MB.` });
  console.error(err);
  res.status(err.status ?? 500).json({ error: "Something went wrong on the server." });
});

server.listen(ENV.port, () => {
  console.log(`Exam Corrector running at http://localhost:${ENV.port}/ (${isDev ? "development" : "production"})`);
  console.log(gemini.configured ? `AI grading enabled (${gemini.model}).` : "AI grading disabled: set GEMINI_API_KEY to enable it. Manual grading still works.");
});
