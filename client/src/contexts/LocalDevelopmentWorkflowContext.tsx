import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useTeacherAuth } from "./TeacherAuthContext";

export type LocalDevelopmentWorkspace = { teacherName: string; teacherEmail: string; workflowId: string; workspaceKey: string };
type Value = { workspace: LocalDevelopmentWorkspace | null };
const Context = createContext<Value | null>(null);

function storageKey(teacherId: string) { return `exam-corrector.local-development-workspace.${teacherId}`; }

export function LocalDevelopmentWorkflowProvider({ children }: { children: React.ReactNode }) {
  const { teacher, mode } = useTeacherAuth();
  const [workspace, setWorkspace] = useState<LocalDevelopmentWorkspace | null>(null);
  useEffect(() => {
    if (mode !== "local-test" || !teacher) { setWorkspace(null); return; }
    const key = storageKey(teacher.id);
    try {
      const existing = localStorage.getItem(key);
      if (existing) { setWorkspace(JSON.parse(existing) as LocalDevelopmentWorkspace); return; }
      const next = { teacherName: teacher.name, teacherEmail: teacher.email, workflowId: crypto.randomUUID(), workspaceKey: crypto.randomUUID() };
      localStorage.setItem(key, JSON.stringify(next)); setWorkspace(next);
    } catch { setWorkspace(null); }
  }, [teacher, mode]);
  const value = useMemo(() => ({ workspace }), [workspace]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLocalDevelopmentWorkspace() {
  const value = useContext(Context);
  if (!value) throw new Error("useLocalDevelopmentWorkspace must be used within LocalDevelopmentWorkflowProvider");
  return value;
}
