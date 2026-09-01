import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { isLocalDevelopmentMode, supabase, SUPABASE_ACCESS_TOKEN_KEY } from "@/lib/supabase";

export type TeacherIdentity = { id: string; email: string; name: string; source: "supabase" | "local-test" };
type TeacherAuthValue = {
  teacher: TeacherIdentity | null;
  loading: boolean;
  mode: "supabase" | "local-test" | "unconfigured";
  error: string | null;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  sendMagicLink: (email: string) => Promise<void>;
  signInForLocalTest: (name: string, email: string) => void;
  signOut: () => Promise<void>;
};

const LOCAL_TEACHER_KEY = "exam-corrector.local-test-teacher";
const TeacherAuthContext = createContext<TeacherAuthValue | null>(null);

function mapUser(user: User): TeacherIdentity {
  return { id: user.id, email: user.email ?? "", name: String(user.user_metadata.full_name ?? user.user_metadata.name ?? user.email ?? "Teacher"), source: "supabase" };
}

function readLocalTeacher(): TeacherIdentity | null {
  try { const stored = localStorage.getItem(LOCAL_TEACHER_KEY); return stored ? JSON.parse(stored) as TeacherIdentity : null; } catch { return null; }
}

export function TeacherAuthProvider({ children }: { children: React.ReactNode }) {
  const [teacher, setTeacher] = useState<TeacherIdentity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mode: TeacherAuthValue["mode"] = supabase ? "supabase" : isLocalDevelopmentMode ? "local-test" : "unconfigured";

  useEffect(() => {
    if (!supabase) { setTeacher(isLocalDevelopmentMode ? readLocalTeacher() : null); setLoading(false); return; }
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(sessionError.message);
      const user = data.session?.user ?? null;
      if (data.session?.access_token) localStorage.setItem(SUPABASE_ACCESS_TOKEN_KEY, data.session.access_token);
      setTeacher(user ? mapUser(user) : null); setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token) localStorage.setItem(SUPABASE_ACCESS_TOKEN_KEY, session.access_token);
      else localStorage.removeItem(SUPABASE_ACCESS_TOKEN_KEY);
      setTeacher(session?.user ? mapUser(session.user) : null);
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  const value = useMemo<TeacherAuthValue>(() => ({
    teacher, loading, mode, error,
    async signInWithPassword(email, password) {
      if (!supabase) throw new Error("Supabase Auth is not configured in this environment.");
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async sendMagicLink(email) {
      if (!supabase) throw new Error("Supabase Auth is not configured in this environment.");
      const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
      if (error) throw error;
    },
    signInForLocalTest(name, email) {
      if (!isLocalDevelopmentMode) throw new Error("Local test identity is disabled outside development.");
      const identity = { id: `local-${crypto.randomUUID()}`, name: name.trim() || "Local test teacher", email: email.trim().toLowerCase() || "teacher@local.test", source: "local-test" as const };
      localStorage.setItem(LOCAL_TEACHER_KEY, JSON.stringify(identity)); setTeacher(identity);
    },
    async signOut() {
      localStorage.removeItem(SUPABASE_ACCESS_TOKEN_KEY); localStorage.removeItem(LOCAL_TEACHER_KEY);
      if (supabase) { const { error } = await supabase.auth.signOut(); if (error) throw error; }
      setTeacher(null);
    },
  }), [teacher, loading, mode, error]);
  return <TeacherAuthContext.Provider value={value}>{children}</TeacherAuthContext.Provider>;
}

export function useTeacherAuth() {
  const value = useContext(TeacherAuthContext);
  if (!value) throw new Error("useTeacherAuth must be used within TeacherAuthProvider");
  return value;
}
