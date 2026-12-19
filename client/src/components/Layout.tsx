import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { trpc } from "@/lib/trpc";
import { useTheme } from "@/lib/theme";
import { LogOut, Moon, Settings, Sun } from "lucide-react";
import { Link } from "wouter";
import { Logo } from "./Logo";

export function Layout({ children }: { children: React.ReactNode }) {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery();
  const status = trpc.system.status.useQuery();
  const logout = trpc.auth.logout.useMutation({ onSuccess: () => { utils.invalidate(); window.history.replaceState(null, "", "/"); } });
  const { dark, toggle } = useTheme();
  const initials = (me.data?.name ?? "?").split(/\s+/).map(s => s[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="min-h-screen">
      <header className="no-print sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <Link href="/"><Logo /></Link>
          <nav className="ml-4 hidden text-sm sm:block">
            <Link href="/" className="text-muted-foreground hover:text-foreground">Exams</Link>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {status.data && !status.data.aiConfigured && (
              <span className="hidden rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-xs text-foreground md:inline">AI off · manual grading</span>
            )}
            <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle dark mode">{dark ? <Sun /> : <Moon />}</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="grid size-8 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground" aria-label="Account menu">{initials}</button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="font-medium">{me.data?.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{me.data?.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild><Link href="/settings"><Settings /> Settings</Link></DropdownMenuItem>
                <DropdownMenuItem onClick={() => logout.mutate()}><LogOut /> Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
