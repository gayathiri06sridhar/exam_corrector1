import { FormEvent, useEffect, useState } from "react";
import { ArrowUpRight, Braces, KeyRound, ScanLine, Send } from "lucide-react";
import { useLocation } from "wouter";
import { useTeacherAuth } from "@/contexts/TeacherAuthContext";
import { BrandLogo } from "@/components/BrandLogo";

export default function Home() {
  const [, setLocation] = useLocation();
  const { teacher, mode, error: authError, signInWithPassword, sendMagicLink, signInForLocalTest } = useTeacherAuth();
  const [teacherName, setTeacherName] = useState("");
  const [teacherEmail, setTeacherEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"password" | "magic" | null>(null);

  useEffect(() => {
    if (teacher) setLocation("/dashboard");
  }, [teacher, setLocation]);
  if (teacher) return null;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!teacherEmail.includes("@") || !password) {
      setError("Enter your Supabase account email and password.");
      return;
    }
    setPending("password"); setError("");
    signInWithPassword(teacherEmail, password).catch(reason => setError(reason instanceof Error ? reason.message : "Sign-in failed.")).finally(() => setPending(null));
  };

  const handleMagicLink = () => {
    if (!teacherEmail.includes("@")) { setError("Enter your account email to request a magic link."); return; }
    setPending("magic"); setError("");
    sendMagicLink(teacherEmail).then(() => setError("Magic link sent. Check your inbox to continue securely.")).catch(reason => setError(reason instanceof Error ? reason.message : "Magic link request failed.")).finally(() => setPending(null));
  };

  return (
    <div className="sign-in-page">
      <div className="formula formula-one">∫<sub>0</sub><sup>1</sup> f(x) dx</div>
      <div className="formula formula-two">y = mx + c</div>
      <div className="formula formula-three">Σ score<sub>i</sub> / n</div>
      <div className="wireframe wireframe-cyan" aria-hidden="true" />
      <div className="wireframe wireframe-pink" aria-hidden="true" />

      <header className="sign-in-brand">
        <div className="brand-mark"><BrandLogo decorative /></div>
        <div><p className="eyebrow">Assessment systems</p><p className="brand-name">Exam Corrector</p></div>
      </header>

      <main className="sign-in-layout">
        <section className="sign-in-intro">
          <div className="page-kicker"><span>α.01</span><i /> Teacher workspace</div>
          <h1>Assess answers<br /><em>with a clearer</em><br />signal.</h1>
          <p>Upload assessment media, define fair correction policy, and review Gemini-backed evidence before approving a result.</p>
          <div className="signal-list" aria-label="Product capabilities">
            <div><ScanLine size={17} /><span>Staged assessment pipeline</span></div>
            <div><Braces size={17} /><span>Structured teacher review</span></div>
          </div>
        </section>

        <section className="sign-in-card" aria-labelledby="sign-in-title">
          <div className="card-corner">ACCOUNT<br />READY</div>
          <p className="eyebrow">Secure teacher access</p>
          <h2 id="sign-in-title">Enter workspace</h2>
          <p className="muted-copy">Production access uses Supabase Auth. Teacher accounts own their assessment media, rubrics, and results.</p>
          <form onSubmit={handleSubmit} className="technical-form">
            <label htmlFor="teacher-name">Teacher name <span>LOCAL TEST ONLY</span></label>
            <input id="teacher-name" value={teacherName} onChange={event => setTeacherName(event.target.value)} placeholder="e.g. Dr. Asha Raman" autoComplete="name" />
            <label htmlFor="teacher-email">Account email <span>REQUIRED</span></label>
            <input id="teacher-email" value={teacherEmail} onChange={event => setTeacherEmail(event.target.value)} placeholder="teacher@institution.edu" type="email" autoComplete="email" required />
            <label htmlFor="teacher-password">Password <span>SUPABASE AUTH</span></label>
            <input id="teacher-password" value={password} onChange={event => setPassword(event.target.value)} type="password" autoComplete="current-password" />
            {error || authError ? <p className="form-error" role="alert">{error || authError}</p> : null}
            <button disabled={mode !== "supabase" || pending !== null} className="technical-primary-button" type="submit"><KeyRound size={17} /> {pending === "password" ? "Signing in…" : "Sign in securely"}</button>
            <button disabled={mode !== "supabase" || pending !== null} className="sample-session-link" onClick={handleMagicLink} type="button"><Send size={14} /> {pending === "magic" ? "Sending magic link…" : "Email a magic link"}</button>
            {mode === "local-test" ? <button className="sample-session-link" type="button" onClick={() => signInForLocalTest(teacherName, teacherEmail)}>Use local test identity <ArrowUpRight size={14} /></button> : null}
            {mode === "unconfigured" ? <p className="form-error">Supabase authentication has not been configured by the owner.</p> : null}
          </form>
        </section>
      </main>

      <footer className="sign-in-footer"><span>PRIVATE WORKSPACE / V1</span><span>INGEST → ANALYSIS → REVIEW</span></footer>
    </div>
  );
}
