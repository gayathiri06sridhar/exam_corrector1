import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Logo } from "@/components/Logo";
import { trpc } from "@/lib/trpc";
import { BarChart3, FileCheck2, Loader2, ScanLine, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import { useState } from "react";

const FEATURES = [
  { icon: ScanLine, title: "Reads handwriting", text: "Upload scanned PDFs or phone photos of answer sheets. Every page is read." },
  { icon: Sparkles, title: "Rubric-based scoring", text: "Marks per criterion with quoted evidence, in strict, normal or partial-credit mode." },
  { icon: UserCheck, title: "Teacher has final say", text: "Review side by side with the sheet, adjust any mark, then approve." },
  { icon: BarChart3, title: "Class analytics", text: "Score distribution, pass rate and the questions your class found hardest." },
  { icon: FileCheck2, title: "Reports & export", text: "Printable per-student reports and a CSV for your gradebook." },
  { icon: ShieldCheck, title: "Private by default", text: "Self-hosted. Files and results stay on your server." },
];

function AuthCard() {
  const utils = trpc.useUtils();
  const status = trpc.system.status.useQuery();
  const [error, setError] = useState<string | null>(null);
  const onSuccess = () => utils.auth.me.invalidate();
  const onError = (e: { message: string }) => setError(e.message);
  const login = trpc.auth.login.useMutation({ onSuccess, onError });
  const register = trpc.auth.register.useMutation({ onSuccess, onError });
  const busy = login.isPending || register.isPending;

  const submit = (kind: "login" | "register") => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email")), password = String(f.get("password"));
    if (kind === "login") login.mutate({ email, password });
    else register.mutate({ name: String(f.get("name")), email, password });
  };

  return (
    <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-xl shadow-primary/5">
      <Tabs defaultValue="login" onValueChange={() => setError(null)}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="login">Sign in</TabsTrigger>
          <TabsTrigger value="register" disabled={status.data?.allowSignup === false}>Create account</TabsTrigger>
        </TabsList>
        <TabsContent value="login">
          <form className="mt-4 grid gap-4" onSubmit={submit("login")}>
            <div className="grid gap-1.5"><Label htmlFor="li-email">Email</Label><Input id="li-email" name="email" type="email" autoComplete="email" required /></div>
            <div className="grid gap-1.5"><Label htmlFor="li-pw">Password</Label><Input id="li-pw" name="password" type="password" autoComplete="current-password" required /></div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Sign in</Button>
          </form>
        </TabsContent>
        <TabsContent value="register">
          <form className="mt-4 grid gap-4" onSubmit={submit("register")}>
            <div className="grid gap-1.5"><Label htmlFor="r-name">Your name</Label><Input id="r-name" name="name" autoComplete="name" required /></div>
            <div className="grid gap-1.5"><Label htmlFor="r-email">Email</Label><Input id="r-email" name="email" type="email" autoComplete="email" required /></div>
            <div className="grid gap-1.5"><Label htmlFor="r-pw">Password</Label><Input id="r-pw" name="password" type="password" autoComplete="new-password" minLength={8} required /><span className="text-xs text-muted-foreground">At least 8 characters.</span></div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Create account</Button>
          </form>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,var(--accent),transparent_60%)]">
      <header className="mx-auto flex h-16 max-w-6xl items-center px-6"><Logo /></header>
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-10 lg:grid-cols-[1.2fr_1fr] lg:py-20">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground"><Sparkles className="size-3.5 text-primary" /> AI-assisted grading, teacher-approved</span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">Mark a whole class<br /><span className="text-primary">in minutes, not evenings.</span></h1>
          <p className="mt-5 max-w-xl text-lg text-muted-foreground">Upload the question paper and your students' answer sheets. Exam Corrector scores each answer against your rubric, shows its evidence, and leaves the final mark to you.</p>
        </div>
        <div className="flex justify-center lg:justify-end"><AuthCard /></div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-20 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(f => (
          <div key={f.title} className="rounded-xl border bg-card/70 p-5">
            <f.icon className="size-5 text-primary" />
            <h3 className="mt-3 font-semibold">{f.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{f.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
