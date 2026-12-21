import { ArrowLeft, KeyRound } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { requireAdminSession } from "@/server/admin/auth";
import { ChangePasswordForm } from "./change-password-form";

export const dynamic = "force-dynamic";

export default async function TrocarSenhaPage() {
  const session = await requireAdminSession({ allowPasswordChangeOnly: true });

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--bg)] px-4 py-8">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--acento)]">
            <KeyRound className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
              Trocar senha
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Conta:{" "}
              <span className="font-mono text-[var(--text)]">
                {session.username}
              </span>
            </p>
          </div>
        </div>

        {session.mustChangePassword ? (
          <div
            role="status"
            className="rounded-xl border border-[var(--text-warn)]/40 bg-[var(--surface)] px-4 py-3 text-sm text-[var(--text-warn)]"
          >
            Troca obrigatória no primeiro acesso. Defina uma nova senha para
            continuar para o painel.
          </div>
        ) : null}

        <Card>
          <ChangePasswordForm />
        </Card>

        {!session.mustChangePassword ? (
          <div>
            <Link
              href="/"
              className="inline-flex min-h-11 md:min-h-9 items-center gap-2 text-sm font-medium text-[var(--text-muted)] transition-colors duration-150 hover:text-[var(--text)]"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Voltar ao painel</span>
            </Link>
          </div>
        ) : null}
      </div>
    </main>
  );
}
