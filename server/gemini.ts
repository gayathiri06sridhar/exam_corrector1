import { aiGradeSchema, aiRubricSchema, STRICTNESS_INFO, type AiGrade, type Strictness } from "@shared/grading";

const INLINE_LIMIT_BYTES = 14 * 1024 * 1024;

export type MediaPart = { label: string; mimeType: string; bytes: Buffer };

export type GeminiConfig = { apiKey: string; model: string; baseUrl?: string; fetchImpl?: typeof fetch };

export class AiNotConfiguredError extends Error {
  constructor() {
    super("AI grading is not configured. Set GEMINI_API_KEY on the server, or grade manually.");
  }
}

type Part = { text: string } | { inline_data: { mime_type: string; data: string } } | { file_data: { mime_type: string; file_uri: string } };

const GRADE_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    studentNameOnSheet: { type: "STRING", description: "Name written on the answer sheet, or empty if none is visible." },
    criteria: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          criterionId: { type: "STRING" },
          awarded: { type: "NUMBER", description: "Marks awarded, between 0 and the criterion maximum, in steps of 0.5." },
          evidence: { type: "STRING", description: "Short quote or description of what the student wrote, with page if known." },
          feedback: { type: "STRING", description: "One or two sentences addressed to the student." },
        },
        required: ["criterionId", "awarded", "evidence", "feedback"],
      },
    },
    overallFeedback: { type: "STRING", description: "Two to four sentences: strengths, then the most important improvement." },
    confidence: { type: "NUMBER", description: "0 to 1. Lower it for illegible handwriting, missing pages or ambiguous rubric fit." },
    flags: { type: "ARRAY", items: { type: "STRING" }, description: "Issues the teacher must check, e.g. 'Page 2 illegible'. Empty if none." },
  },
  required: ["criteria", "overallFeedback", "confidence", "flags"],
};

const RUBRIC_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    criteria: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          label: { type: "STRING", description: "Short name, e.g. 'Q1 (a) – derivative'." },
          maxMarks: { type: "NUMBER" },
          guidance: { type: "STRING", description: "What earns the marks, accepted alternatives, and common deductions." },
        },
        required: ["label", "maxMarks", "guidance"],
      },
    },
  },
  required: ["criteria"],
};

export type GradingInput = {
  exam: { title: string; subject: string; strictness: Strictness; instructions: string; answerKeyText: string };
  criteria: { id: string; label: string; maxMarks: number; guidance: string }[];
  student: { name: string; rollNumber: string };
  questionFiles: MediaPart[];
  keyFiles: MediaPart[];
  answerFiles: MediaPart[];
};

export function gradingSystemPrompt(strictness: Strictness) {
  return [
    "You are an experienced, fair examiner helping a teacher mark a student's handwritten or typed exam answers.",
    "Read the question paper, the answer key (if given) and every page of the student's answer sheet carefully.",
    "Score each rubric criterion independently. Never award more than a criterion's maximum. Use half marks where appropriate.",
    "Base every mark on evidence visible in the answer sheet. If an answer is missing, award 0 and say so.",
    "If handwriting is illegible or pages appear missing, lower confidence and add a flag instead of guessing.",
    STRICTNESS_INFO[strictness].prompt,
    "Your output is a draft for teacher review, not a final grade.",
  ].join("\n");
}

export function gradingRubricText(input: GradingInput) {
  const lines = input.criteria.map(c => `- id: ${c.id} | ${c.label} | max ${c.maxMarks} marks${c.guidance ? ` | guidance: ${c.guidance}` : ""}`);
  const total = input.criteria.reduce((t, c) => t + c.maxMarks, 0);
  return [
    `Exam: ${input.exam.title}${input.exam.subject ? ` (${input.exam.subject})` : ""}`,
    input.exam.instructions ? `Teacher instructions: ${input.exam.instructions}` : "",
    `Rubric (total ${total} marks). Return exactly one entry per criterion id:`,
    ...lines,
  ].filter(Boolean).join("\n");
}

export class GeminiClient {
  private fetch: typeof fetch;
  private api: string;
  constructor(private cfg: GeminiConfig) {
    this.fetch = cfg.fetchImpl ?? fetch;
    this.api = (cfg.baseUrl || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
  }

  get configured() {
    return Boolean(this.cfg.apiKey);
  }

  get model() {
    return this.cfg.model;
  }

  private async request(url: string, init: RequestInit, attempt = 0): Promise<Response> {
    const res = await this.fetch(url, { ...init, headers: { "x-goog-api-key": this.cfg.apiKey, ...(init.headers ?? {}) } });
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise(r => setTimeout(r, 1500 * 2 ** attempt));
      return this.request(url, init, attempt + 1);
    }
    return res;
  }

  private async uploadFile(part: MediaPart): Promise<string> {
    const start = await this.request(`${this.api}/upload/v1beta/files`, {
      method: "POST",
      headers: {
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(part.bytes.length),
        "X-Goog-Upload-Header-Content-Type": part.mimeType,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ file: { display_name: part.label.slice(0, 100) } }),
    });
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!start.ok || !uploadUrl) throw new Error(`Gemini file upload failed to start (${start.status}).`);
    const done = await this.request(uploadUrl, {
      method: "POST",
      headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
      body: new Uint8Array(part.bytes),
    });
    if (!done.ok) throw new Error(`Gemini file upload failed (${done.status}).`);
    let file = (await done.json()).file as { name: string; uri: string; state?: string };
    for (let i = 0; file.state === "PROCESSING" && i < 60; i++) {
      await new Promise(r => setTimeout(r, 2000));
      file = await (await this.request(`${this.api}/v1beta/${file.name}`, { method: "GET" })).json();
    }
    if (file.state === "FAILED") throw new Error(`Gemini could not process ${part.label}.`);
    return file.uri;
  }

  private async mediaParts(files: MediaPart[], useFileApi: boolean): Promise<Part[]> {
    const parts: Part[] = [];
    for (const f of files) {
      parts.push({ text: `[${f.label}]` });
      if (useFileApi) parts.push({ file_data: { mime_type: f.mimeType, file_uri: await this.uploadFile(f) } });
      else parts.push({ inline_data: { mime_type: f.mimeType, data: f.bytes.toString("base64") } });
    }
    return parts;
  }

  private async generate(system: string, parts: Part[], schema: object): Promise<unknown> {
    if (!this.configured) throw new AiNotConfiguredError();
    const res = await this.request(`${this.api}/v1beta/models/${encodeURIComponent(this.cfg.model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.1, responseMimeType: "application/json", responseSchema: schema },
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = body?.error?.message ?? `HTTP ${res.status}`;
      throw new Error(`Gemini request failed: ${msg}`);
    }
    const candidate = body?.candidates?.[0];
    const text = candidate?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    if (!text) {
      const reason = candidate?.finishReason ?? body?.promptFeedback?.blockReason ?? "no content";
      throw new Error(`Gemini returned no result (${reason}).`);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Gemini returned malformed JSON.");
    }
  }

  async grade(input: GradingInput): Promise<AiGrade> {
    if (!input.answerFiles.length) throw new Error("This student has no answer sheet uploaded.");
    if (!input.criteria.length) throw new Error("Add at least one rubric criterion before grading.");
    const all = [...input.questionFiles, ...input.keyFiles, ...input.answerFiles];
    const useFileApi = all.reduce((t, f) => t + f.bytes.length, 0) * 1.37 > INLINE_LIMIT_BYTES;

    const parts: Part[] = [{ text: gradingRubricText(input) }];
    if (input.questionFiles.length) parts.push({ text: "QUESTION PAPER:" }, ...(await this.mediaParts(input.questionFiles, useFileApi)));
    if (input.keyFiles.length || input.exam.answerKeyText) {
      parts.push({ text: "ANSWER KEY / MODEL ANSWERS:" });
      if (input.exam.answerKeyText) parts.push({ text: input.exam.answerKeyText });
      parts.push(...(await this.mediaParts(input.keyFiles, useFileApi)));
    }
    parts.push({ text: `STUDENT ANSWER SHEET — ${input.student.name}${input.student.rollNumber ? ` (roll ${input.student.rollNumber})` : ""}:` });
    parts.push(...(await this.mediaParts(input.answerFiles, useFileApi)));
    parts.push({ text: "Now grade the student's answers against the rubric and return the JSON result." });

    const raw = await this.generate(gradingSystemPrompt(input.exam.strictness), parts, GRADE_RESPONSE_SCHEMA);
    return aiGradeSchema.parse(raw);
  }

  async suggestRubric(input: { title: string; subject: string; instructions: string; answerKeyText: string; questionFiles: MediaPart[]; keyFiles: MediaPart[] }) {
    if (!input.questionFiles.length && !input.answerKeyText.trim()) throw new Error("Upload a question paper or type an answer key first.");
    const all = [...input.questionFiles, ...input.keyFiles];
    const useFileApi = all.reduce((t, f) => t + f.bytes.length, 0) * 1.37 > INLINE_LIMIT_BYTES;
    const parts: Part[] = [
      { text: `Exam: ${input.title}${input.subject ? ` (${input.subject})` : ""}\n${input.instructions ? `Teacher instructions: ${input.instructions}` : ""}` },
    ];
    if (input.questionFiles.length) parts.push({ text: "QUESTION PAPER:" }, ...(await this.mediaParts(input.questionFiles, useFileApi)));
    if (input.answerKeyText || input.keyFiles.length) {
      parts.push({ text: "ANSWER KEY:" });
      if (input.answerKeyText) parts.push({ text: input.answerKeyText });
      parts.push(...(await this.mediaParts(input.keyFiles, useFileApi)));
    }
    parts.push({
      text: "Create a marking rubric with one criterion per question or sub-question. Use the marks printed on the paper when visible; otherwise choose sensible marks. Guidance must say what earns full marks and what partial answers earn.",
    });
    const raw = await this.generate("You are an expert examiner who writes clear, fair marking schemes.", parts, RUBRIC_RESPONSE_SCHEMA);
    return aiRubricSchema.parse(raw).criteria.map(c => ({ ...c, maxMarks: Math.max(0.5, Math.round(c.maxMarks * 2) / 2) }));
  }
}
