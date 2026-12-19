import { createTRPCReact } from "@trpc/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";

export const trpc = createTRPCReact<AppRouter>();
export type RouterOutputs = inferRouterOutputs<AppRouter>;
export type ExamBundle = RouterOutputs["exams"]["get"];
export type StudentEntry = ExamBundle["students"][number];
export type ExamFile = ExamBundle["questionFiles"][number];
