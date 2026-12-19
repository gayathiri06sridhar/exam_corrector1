import { z } from "zod";

export const STRICTNESS = ["strict", "normal", "lenient"] as const;
export type Strictness = (typeof STRICTNESS)[number];

export const STRICTNESS_INFO: Record<Strictness, { label: string; description: string; prompt: string }> = {
  strict: {
    label: "Strict",
    description: "Marks only for explicit, verifiable evidence. No inferred steps.",
    prompt:
      "STRICT: Award marks only when the answer sheet contains explicit, verifiable evidence for the criterion. Do not infer missing steps, terminology or conclusions. Penalise incorrect notation and units.",
  },
  normal: {
    label: "Normal",
    description: "Correct method and conclusion, tolerant of minor slips.",
    prompt:
      "NORMAL: Award marks for a substantively correct method and conclusion. Tolerate minor, non-essential slips in notation, arithmetic or presentation, deducting lightly.",
  },
  lenient: {
    label: "Partial credit",
    description: "Proportional marks for every concept or step shown.",
    prompt:
      "PARTIAL CREDIT: Award marks proportionally for each correct concept or method step that is shown, even when the final answer is wrong. Explain what was missing for full credit.",
  },
};

export const SUPPORTED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const;
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export type FileKind = "question" | "key" | "answer";

export const criterionInputSchema = z.object({
  label: z.string().trim().min(1).max(200),
  maxMarks: z.number().min(0.5).max(1000),
  guidance: z.string().max(4000).default(""),
});
export type CriterionInput = z.infer<typeof criterionInputSchema>;

/** Shape the AI must return for one student. Criterion ids refer to the rubric. */
export const aiGradeSchema = z.object({
  studentNameOnSheet: z.string().default(""),
  criteria: z.array(
    z.object({
      criterionId: z.string(),
      awarded: z.number().min(0),
      evidence: z.string().default(""),
      feedback: z.string().default(""),
    }),
  ),
  overallFeedback: z.string().default(""),
  confidence: z.number().min(0).max(1).default(0.5),
  flags: z.array(z.string()).default([]),
});
export type AiGrade = z.infer<typeof aiGradeSchema>;

export const aiRubricSchema = z.object({
  criteria: z.array(z.object({ label: z.string(), maxMarks: z.number(), guidance: z.string().default("") })).min(1),
});

export type CriterionScore = { criterionId: string; awarded: number; evidence: string; feedback: string };

/** Clamp AI-awarded marks into [0, max], rounded to the nearest half mark, and keep only known criteria. */
export function normaliseScores(
  criteria: { id: string; maxMarks: number }[],
  scores: { criterionId: string; awarded: number; evidence?: string; feedback?: string }[],
): CriterionScore[] {
  return criteria.map(c => {
    const found = scores.find(s => s.criterionId === c.id);
    const raw = Number.isFinite(found?.awarded) ? Number(found!.awarded) : 0;
    const awarded = Math.min(c.maxMarks, Math.max(0, Math.round(raw * 2) / 2));
    return { criterionId: c.id, awarded, evidence: found?.evidence ?? "", feedback: found?.feedback ?? "" };
  });
}

export function sumScores(scores: { awarded: number }[]) {
  return Math.round(scores.reduce((t, s) => t + s.awarded, 0) * 100) / 100;
}

export const DEFAULT_GRADE_BANDS = [
  { min: 90, grade: "A+" },
  { min: 80, grade: "A" },
  { min: 70, grade: "B" },
  { min: 60, grade: "C" },
  { min: 50, grade: "D" },
  { min: 40, grade: "E" },
  { min: 0, grade: "F" },
];

export function letterGrade(percent: number, passMark = 40) {
  if (percent < passMark) return "F";
  return DEFAULT_GRADE_BANDS.find(b => percent >= b.min)?.grade ?? "F";
}

export function percent(total: number, max: number) {
  return max > 0 ? Math.round((total / max) * 1000) / 10 : 0;
}

export type Stats = { count: number; mean: number; median: number; min: number; max: number; stdDev: number; passRate: number };

export function summarise(percents: number[], passMark = 40): Stats {
  const n = percents.length;
  if (!n) return { count: 0, mean: 0, median: 0, min: 0, max: 0, stdDev: 0, passRate: 0 };
  const sorted = [...percents].sort((a, b) => a - b);
  const mean = sorted.reduce((a, b) => a + b, 0) / n;
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const variance = sorted.reduce((t, v) => t + (v - mean) ** 2, 0) / n;
  const r = (v: number) => Math.round(v * 10) / 10;
  return {
    count: n,
    mean: r(mean),
    median: r(median),
    min: r(sorted[0]),
    max: r(sorted[n - 1]),
    stdDev: r(Math.sqrt(variance)),
    passRate: r((sorted.filter(p => p >= passMark).length / n) * 100),
  };
}

/** Ten 10-point buckets: 0-9, 10-19 … 90-100. */
export function histogram(percents: number[]) {
  const buckets = Array.from({ length: 10 }, (_, i) => ({ range: `${i * 10}–${i === 9 ? 100 : i * 10 + 9}`, count: 0 }));
  for (const p of percents) buckets[Math.min(9, Math.floor(p / 10))].count++;
  return buckets;
}

/** Parse pasted "Name, Roll" lines (comma, tab or semicolon separated). Roll is optional. */
export function parseStudentList(text: string) {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .filter(line => !/^name\s*[,;\t]/i.test(line))
    .map(line => {
      const [name, roll = ""] = line.split(/\s*[,;\t]\s*/);
      return { name: name.trim(), rollNumber: roll.trim() };
    })
    .filter(s => s.name.length > 0);
}

export function csvEscape(value: unknown) {
  const s = value == null ? "" : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export type EvaluationStatus = "pending" | "grading" | "graded" | "approved" | "failed";

function normaliseName(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Match an uploaded filename to a student by a roll-number token, else by full name. Ambiguous matches return null. */
export function matchStudent<T extends { name: string; rollNumber: string }>(fileName: string, students: T[]): T | null {
  const base = normaliseName(fileName.replace(/\.[^.]+$/, ""));
  const tokens = new Set(base.split(" ").map(t => t.replace(/^0+(?=\d)/, "")));
  const byRoll = students.filter(s => s.rollNumber && tokens.has(normaliseName(s.rollNumber).replace(/^0+(?=\d)/, "")));
  if (byRoll.length === 1) return byRoll[0];
  const byName = students
    .filter(s => normaliseName(s.name) && ` ${base} `.includes(` ${normaliseName(s.name)} `))
    .sort((a, b) => normaliseName(b.name).length - normaliseName(a.name).length);
  if (byName.length === 1) return byName[0];
  // Prefer the single longest name when one contains another ("Ben Ortiz Jr" over "Ben Ortiz").
  const longest = byName[0] && normaliseName(byName[0].name);
  if (byName.length > 1 && byName.slice(1).every(s => longest !== normaliseName(s.name) && longest.includes(normaliseName(s.name)))) return byName[0];
  return null;
}
