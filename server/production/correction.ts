import { z } from "zod";

export const correctionModeSchema = z.enum(["strict", "normal", "partial_credit"]);
export type CorrectionMode = z.infer<typeof correctionModeSchema>;

export const rubricItemSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(2).max(200),
  maxMarks: z.number().positive().max(1000),
  requiredEvidence: z.string().max(4000).optional(),
  acceptedAlternatives: z.array(z.string().min(1).max(500)).max(20).default([]),
  deductions: z.array(z.string().min(1).max(500)).max(20).default([]),
});
export type RubricItem = z.infer<typeof rubricItemSchema>;

export const correctionModePolicy: Record<CorrectionMode, string> = {
  strict: "Award marks only for explicit, verifiable rubric evidence. Do not infer omitted method steps, terminology, or conclusions. Apply stated deductions consistently.",
  normal: "Award marks for substantively correct method and conclusion. Tolerate minor notation, presentation, or arithmetic defects only where the rubric does not make them essential.",
  partial_credit: "Award marks proportionally for each demonstrated concept or method step. Explain every partial award and identify missing evidence; never award unsupported full credit.",
};

export function buildCorrectionInstruction(mode: CorrectionMode, rubric: RubricItem[]) {
  const totalMarks = rubric.reduce((sum, item) => sum + item.maxMarks, 0);
  return [
    `Correction mode: ${mode}. ${correctionModePolicy[mode]}`,
    `Total available marks: ${totalMarks}.`,
    "Evaluate each rubric item independently. Cite observable source evidence or explicitly state that evidence is unavailable.",
    JSON.stringify(rubric),
  ].join("\n\n");
}
