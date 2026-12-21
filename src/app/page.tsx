import { Activity, Globe, KeyRound, LogOut, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { SubmitButton } from "@/components/ui/button";
import { Card, CardHeader, Section } from "@/components/ui/card";
import { adminLogoutAction } from "@/server/actions/admin-auth";
import { requireAdminSession } from "@/server/admin/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await requireAdminSession();

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex min-w-0 max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--acento)]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold tracking-tight sm:text-lg">
                Mutano Pulse
              </h1>
              <p className="truncate text-xs text-[var(--text-muted)]">
                Sessão ativa:{" "}
                <span className="font-mono text-[var(--text)]">
                  {session.username}
                </span>
              </p>
            </div>
          </div>

          <nav
            aria-label="Ações da conta"
            className="flex flex-wrap items-center gap-2"
          >
            <Link
              href="/sites"
              className="inline-flex min-h-11 md:min-h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-3)]"
            >
              <Globe className="h-4 w-4" aria-hidden="true" />
              <span>Gerenciar sites</span>
            </Link>

            <Link
              href="/trocar-senha"
              className="inline-flex min-h-11 md:min-h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-3)]"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>Trocar senha</span>
            </Link>

            <form action={adminLogoutAction}>
              <SubmitButton
                variant="outline"
                size="sm"
                pendingLabel="Saindo..."
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sair</span>
              </SubmitButton>
            </form>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <Section>
          <Card>
            <CardHeader
              title="Fundação operacional"
              description="Fase 1 concluída: schema multi-site, CSP com nonce, rate limit compartilhado e autenticação isolada."
              action={
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-2)] px-3 py-1 text-xs font-medium text-[var(--text-in)]">
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  Auth ativa
                </span>
              }
            />
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-4">
                <dt className="text-xs font-medium text-[var(--text-muted)]">
                  Sites monitorados
                </dt>
                <dd className="tnum mt-1 text-2xl font-semibold">0</dd>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Gestão e ingestão entram nas Fases 2 e 3.
                </p>
              </div>
              <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-4">
                <dt className="text-xs font-medium text-[var(--text-muted)]">
                  Health check
                </dt>
                <dd className="mt-1 font-mono text-sm font-medium text-[var(--text)]">
                  GET /api/health
                </dd>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Verificação de banco com timeout de 3s.
                </p>
              </div>
              <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-4">
                <dt className="text-xs font-medium text-[var(--text-muted)]">
                  Versão da sessão
                </dt>
                <dd className="tnum mt-1 font-mono text-2xl font-semibold">
                  v{session.sessionVersion}
                </dd>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Revogável instantaneamente no logout.
                </p>
              </div>
            </dl>
          </Card>
        </Section>
      </main>
    </div>
  );
}
