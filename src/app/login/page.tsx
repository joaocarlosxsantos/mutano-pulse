import { redirect } from "next/navigation";
import { BrandMark } from "@/components/pulse/brand-mark";
import { Card } from "@/components/ui/card";
import { getAdminSession } from "@/server/admin/auth";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getAdminSession();
  if (session) {
    redirect(session.mustChangePassword ? "/trocar-senha" : "/");
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--bg)] px-4 py-8">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--acento)]">
            <BrandMark className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
              Mutano Pulse
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Telemetria e saúde multi-site
            </p>
          </div>
        </div>

        <Card>
          <LoginForm />
        </Card>
      </div>
    </main>
  );
}
