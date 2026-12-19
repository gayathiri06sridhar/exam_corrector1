import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

export default function SettingsPage() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery();
  const status = trpc.system.status.useQuery();
  const profile = trpc.auth.updateProfile.useMutation({ onSuccess: () => { toast.success("Profile updated"); utils.auth.me.invalidate(); }, onError: e => toast.error(e.message) });
  const password = trpc.auth.changePassword.useMutation({ onSuccess: () => toast.success("Password changed"), onError: e => toast.error(e.message) });

  return (
    <div className="mx-auto grid max-w-2xl gap-4">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
      <section className="rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Profile</h2>
        <form className="mt-4 grid gap-3" onSubmit={e => { e.preventDefault(); profile.mutate({ name: String(new FormData(e.currentTarget).get("name")) }); }}>
          <div className="grid gap-1.5"><Label>Email</Label><Input value={me.data?.email ?? ""} disabled /></div>
          <div className="grid gap-1.5"><Label htmlFor="name">Display name</Label><Input id="name" name="name" defaultValue={me.data?.name} key={me.data?.name} required /></div>
          <div><Button type="submit" disabled={profile.isPending}>Save profile</Button></div>
        </form>
      </section>
      <section className="rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Change password</h2>
        <form className="mt-4 grid gap-3" onSubmit={e => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          password.mutate({ current: String(f.get("current")), next: String(f.get("next")) }, { onSuccess: () => form.reset() });
        }}>
          <div className="grid gap-1.5"><Label htmlFor="current">Current password</Label><Input id="current" name="current" type="password" autoComplete="current-password" required /></div>
          <div className="grid gap-1.5"><Label htmlFor="next">New password</Label><Input id="next" name="next" type="password" autoComplete="new-password" minLength={8} required /></div>
          <div><Button type="submit" disabled={password.isPending}>Update password</Button></div>
        </form>
      </section>
      <section className="rounded-xl border bg-card p-5 text-sm">
        <h2 className="font-semibold">AI grading</h2>
        <p className="mt-2 text-muted-foreground">
          {status.data?.aiConfigured
            ? <>Enabled, using <code>{status.data.model}</code>.</>
            : <>Disabled. The server administrator can enable it by setting <code>GEMINI_API_KEY</code> in the server's <code>.env</code> file. Manual grading works without it.</>}
        </p>
      </section>
    </div>
  );
}
