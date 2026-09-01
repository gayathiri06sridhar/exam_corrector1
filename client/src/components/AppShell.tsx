import { Link, useLocation } from "wouter";
import {
  Activity,
  ArrowUpRight,
  FileStack,
  LogOut,
  ScanLine,
  Settings2,
  UsersRound,
} from "lucide-react";
import { useTeacherAuth } from "@/contexts/TeacherAuthContext";
import { BrandLogo } from "@/components/BrandLogo";

const navigation = [
  { href: "/dashboard", label: "Command Center", code: "01", icon: Activity },
  { href: "/setup", label: "Paper Setup", code: "02", icon: FileStack },
  { href: "/students", label: "Student Queue", code: "03", icon: UsersRound },
  { href: "/evaluate", label: "Run Evaluation", code: "04", icon: ScanLine },
  { href: "/results", label: "Results Review", code: "05", icon: Settings2 },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const { teacher, signOut, mode } = useTeacherAuth();

  const handleSignOut = () => {
    void signOut().finally(() => setLocation("/"));
  };

  return (
    <div className="blueprint-app min-h-screen text-slate-950">
      <aside className="blueprint-sidebar">
        <div className="brand-block">
          <div className="brand-mark"><BrandLogo decorative /></div>
          <div>
            <p className="eyebrow">Assessment systems</p>
            <p className="brand-name">Exam Corrector</p>
          </div>
        </div>

        <div className="sidebar-ruler"><span>WORKFLOW / α.01</span><i /></div>

        <nav aria-label="Evaluation workflow" className="workflow-navigation">
          {navigation.map(item => {
            const Icon = item.icon;
            const active = location === item.href;
            return (
              <Link key={item.href} href={item.href} className={`workflow-link ${active ? "is-active" : ""}`}>
                <span className="workflow-code">{item.code}</span>
                <Icon size={17} strokeWidth={active ? 2.35 : 1.8} />
                <span>{item.label}</span>
                {active ? <ArrowUpRight className="workflow-arrow" size={15} /> : null}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="teacher-identity">
            <div className="identity-orb">{teacher?.name.charAt(0).toUpperCase()}</div>
            <div>
              <p>{teacher?.name}</p>
              <span>{teacher?.email}</span>
            </div>
          </div>
          <button type="button" onClick={handleSignOut} className="sign-out-button">
            <LogOut size={15} /> {mode === "local-test" ? "End local test" : "Sign out"}
          </button>
        </div>
      </aside>

      <main className="blueprint-main">
        <header className="mobile-header">
          <div className="brand-block">
            <div className="brand-mark"><BrandLogo decorative /></div>
            <span className="brand-name">Exam Corrector</span>
          </div>
          <button type="button" onClick={handleSignOut} aria-label="End simulated session" className="mobile-signout"><LogOut size={18} /></button>
        </header>
        <div className="workspace-canvas">{children}</div>
      </main>
    </div>
  );
}
