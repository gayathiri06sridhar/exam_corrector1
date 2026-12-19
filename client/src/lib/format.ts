import type { EvaluationStatus } from "@shared/grading";

/** SQLite datetime('now') strings are UTC without a zone marker. */
export function sqlDate(s: string) {
  return new Date(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);
}

export const STATUS_LABEL: Record<EvaluationStatus | "no_sheet", string> = {
  no_sheet: "No sheet", pending: "Ready to grade", grading: "Grading…", graded: "Needs review", approved: "Approved", failed: "Failed",
};

export const STATUS_CLASS: Record<EvaluationStatus | "no_sheet", string> = {
  no_sheet: "bg-muted text-muted-foreground",
  pending: "bg-secondary text-secondary-foreground",
  grading: "bg-accent text-accent-foreground",
  graded: "bg-warning/15 text-foreground border border-warning/40",
  approved: "bg-success/15 text-foreground border border-success/40",
  failed: "bg-destructive/10 text-destructive border border-destructive/30",
};
