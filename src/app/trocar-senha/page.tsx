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
        <div className="flex flex-col items-center space-y-2 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--acento)]">
            <KeyRound className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
            Trocar senha
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Conta:{" "}
            <span className="font-mono text-[var(--text)]">
              {session.username}
            </span>
          </p>
        </div>

        {session.mustChangePassword ? (
          <div
            role="status"
            className="rounded-xl border border-[var(--text-warn)]/40 bg-[var(--text-warn)]/10 px-4 py-3 text-sm text-[var(--text-warn)]"
          >
            Troca obrigatória no primeiro acesso. Defina uma nova senha para
            continuar para o painel.
          </div>
        ) : null}

        <Card>
          <ChangePasswordForm />
        </Card>

        {!session.mustChangePassword ? (
          <div className="text-center">
            <Link
              href="/"
              className="inline-flex min-h-11 md:min-h-9 items-center gap-1.5 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Voltar ao painel</span>
            </Link>
          </div>
        ) : null}
      </div>
    </main>
  );
}
