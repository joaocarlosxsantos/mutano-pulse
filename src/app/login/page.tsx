import { ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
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
        <div className="flex flex-col items-center space-y-2 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--acento)]">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
            Mutano Pulse
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Acesso restrito ao painel de monitoramento.
          </p>
        </div>

        <Card>
          <LoginForm />
        </Card>
      </div>
    </main>
  );
}
