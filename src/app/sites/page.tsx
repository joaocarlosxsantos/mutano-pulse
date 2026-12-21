import { ArrowLeft, KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { SitesManager } from "@/components/sites/sites-manager";
import { SubmitButton } from "@/components/ui/button";
import { Section } from "@/components/ui/card";
import type { SiteAdminView } from "@/lib/site-snippets";
import { adminLogoutAction } from "@/server/actions/admin-auth";
import { requireAdminSession } from "@/server/admin/auth";
import { listSitesForAdmin } from "@/server/sites/service";

export const dynamic = "force-dynamic";

function resolvePulseOrigin(headerStore: Headers): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, "");
  }

  const forwardedHost = headerStore.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || headerStore.get("host")?.trim();
  if (host) {
    const proto =
      headerStore.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      (host.startsWith("localhost") || host.startsWith("127.0.0.1")
        ? "http"
        : "https");
    return `${proto}://${host}`;
  }

  return "https://pulse.seudominio.app";
}

export default async function SitesPage() {
  const session = await requireAdminSession();
  const headerStore = await headers();
  const pulseOrigin = resolvePulseOrigin(headerStore);

  let initialSites: SiteAdminView[] = [];
  let dbUnavailable = false;

  try {
    initialSites = await listSitesForAdmin();
  } catch (err) {
    dbUnavailable = true;
    console.error(
      "[sites-page] listSitesForAdmin failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
  }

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
                Mutano Pulse · Gestão de sites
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
            aria-label="Navegação principal"
            className="flex flex-wrap items-center gap-2"
          >
            <Link
              href="/"
              className="inline-flex min-h-11 md:min-h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-3)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Voltar ao painel</span>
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
          <SitesManager
            initialSites={initialSites}
            pulseOrigin={pulseOrigin}
            dbUnavailable={dbUnavailable}
          />
        </Section>
      </main>
    </div>
  );
}
