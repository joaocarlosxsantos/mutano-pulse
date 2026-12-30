"use client";

import {
  Globe,
  LayoutGrid,
  LogOut,
  Moon,
  RefreshCw,
  Settings,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button, SubmitButton } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import {
  applyTheme,
  getServerThemeSnapshot,
  getThemeSnapshot,
  subscribeTheme,
  THEME_STORAGE_KEY,
} from "@/lib/pulse-theme";
import { adminLogoutAction } from "@/server/actions/admin-auth";
import type { HeaderSiteItem, PeriodKey } from "@/server/dashboard/metrics";
import { BrandMark } from "./brand-mark";
import { SITE_STATUS_META } from "./color-tokens";
import { useIsClient } from "./use-is-client";

const PERIOD_OPTIONS: ReadonlyArray<{ key: PeriodKey; label: string }> = [
  { key: "today", label: "Hoje" },
  { key: "7d", label: "7d" },
  { key: "30d", label: "30d" },
  { key: "90d", label: "90d" },
];

const OVERVIEW_REFRESH_LIMIT = 6;

const NAV_LINK_CLASS =
  "inline-flex min-h-11 md:min-h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]";
const NAV_LINK_IDLE =
  "text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]";
const NAV_LINK_ACTIVE = "bg-[var(--surface-2)] text-[var(--text)]";

export interface PulseHeaderProps {
  username: string;
  sites?: HeaderSiteItem[];
  currentSiteSlug?: string;
  period?: PeriodKey;
  /** Segunda faixa com seletor de site, período e atualização. */
  showMonitoringBar?: boolean;
}

export function PulseHeader({
  username,
  sites = [],
  currentSiteSlug,
  period = "30d",
  showMonitoringBar = true,
}: PulseHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isClient = useIsClient();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );

  const isSitesActive = pathname?.startsWith("/sites") ?? false;
  const isVitrineActive = pathname?.startsWith("/vitrine") ?? false;
  const isSettingsActive = pathname?.startsWith("/configuracoes") ?? false;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "dark" || saved === "light") {
        document.documentElement.classList.remove("dark", "light");
        document.documentElement.classList.add(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTheme = () => {
    applyTheme(theme === "dark" ? "light" : "dark");
  };

  const handleSiteChange = (slug: string) => {
    const query = `?periodo=${period}`;
    if (!slug) {
      router.push(`/${query}`);
    } else {
      router.push(`/sites/${encodeURIComponent(slug)}${query}`);
    }
  };

  const handlePeriodChange = (nextPeriod: PeriodKey) => {
    const basePath = currentSiteSlug
      ? `/sites/${encodeURIComponent(currentSiteSlug)}`
      : "/";
    router.push(`${basePath}?periodo=${nextPeriod}`);
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setRefreshError(null);

    try {
      if (currentSiteSlug) {
        const res = await fetch(
          `/api/sites/${encodeURIComponent(currentSiteSlug)}/refresh`,
          { method: "POST" },
        );
        if (!res.ok) {
          setRefreshError(
            res.status === 429
              ? "Limite de atualizações atingido. Aguarde 1 min."
              : "Falha ao atualizar site.",
          );
        }
      } else {
        const results = await Promise.allSettled(
          sites
            .slice(0, OVERVIEW_REFRESH_LIMIT)
            .map((site) =>
              fetch(`/api/sites/${encodeURIComponent(site.slug)}/refresh`, {
                method: "POST",
              }),
            ),
        );
        const failed = results.some(
          (r) => r.status === "rejected" || !r.value.ok,
        );
        if (failed) setRefreshError("Falha ao atualizar alguns sites.");
      }
      router.refresh();
    } catch {
      setRefreshError("Erro de rede ao atualizar.");
    } finally {
      setIsRefreshing(false);
    }
  };

  const currentSite = currentSiteSlug
    ? sites.find((s) => s.slug === currentSiteSlug)
    : undefined;
  const currentDotClass = currentSite
    ? SITE_STATUS_META[currentSite.status].dotClass
    : "bg-[var(--acento)]";

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs">
      <div className="mx-auto flex min-w-0 max-w-6xl flex-col gap-3 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={`/?periodo=${period}`}
              className="group flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
              aria-label="Ir para visão geral do Mutano Pulse"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[var(--acento)] transition-colors duration-150 group-hover:bg-[var(--surface-3)]">
                <BrandMark className="h-5 w-5" />
              </span>
              <span className="truncate text-base font-semibold tracking-tight text-[var(--text)]">
                Mutano Pulse
              </span>
            </Link>
            <div className="flex min-w-0 items-baseline gap-2.5">
              <span className="hidden truncate font-mono text-xs text-[var(--text-muted)] sm:inline">
                {username}
              </span>
            </div>
          </div>

          <nav
            aria-label="Navegação principal"
            className="flex min-w-0 flex-wrap items-center gap-1.5"
          >
            <Link
              href="/sites"
              aria-current={isSitesActive ? "page" : undefined}
              className={cn(
                NAV_LINK_CLASS,
                isSitesActive ? NAV_LINK_ACTIVE : NAV_LINK_IDLE,
              )}
            >
              <Globe className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Sites</span>
            </Link>

            <Link
              href="/vitrine"
              aria-current={isVitrineActive ? "page" : undefined}
              className={cn(
                NAV_LINK_CLASS,
                isVitrineActive ? NAV_LINK_ACTIVE : NAV_LINK_IDLE,
              )}
            >
              <LayoutGrid
                className="h-4 w-4"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>Vitrine</span>
            </Link>

            <Link
              href="/configuracoes"
              aria-current={isSettingsActive ? "page" : undefined}
              className={cn(
                NAV_LINK_CLASS,
                isSettingsActive ? NAV_LINK_ACTIVE : NAV_LINK_IDLE,
              )}
            >
              <Settings className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Configurações</span>
            </Link>

            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={
                isClient && theme === "dark"
                  ? "Ativar tema claro"
                  : "Ativar tema escuro AMOLED"
              }
              title={
                isClient && theme === "dark" ? "Tema claro" : "Tema escuro AMOLED"
              }
            >
              {isClient && theme === "dark" ? (
                <Sun className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
            </Button>

            <form action={adminLogoutAction}>
              <SubmitButton
                variant="outline"
                size="sm"
                pendingLabel="Saindo"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>Sair</span>
              </SubmitButton>
            </form>
          </nav>
        </div>

        {showMonitoringBar ? (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
            <div className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-xs">
              <span
                className={cn("h-2 w-2 shrink-0 rounded-full", currentDotClass)}
                aria-hidden="true"
              />
              <label htmlFor="pulse-site-switcher" className="sr-only">
                Selecionar site
              </label>
              <select
                id="pulse-site-switcher"
                value={currentSiteSlug ?? ""}
                onChange={(e) => handleSiteChange(e.target.value)}
                className="min-h-11 md:min-h-9 w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-medium text-[var(--text)] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--acento)]"
              >
                <option value="">Todos os sites (Visão geral)</option>
                {sites.map((site) => (
                  <option key={site.id} value={site.slug}>
                    {site.name} ({SITE_STATUS_META[site.status].label})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Período de análise"
                className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
              >
                {PERIOD_OPTIONS.map((opt) => {
                  const active = period === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handlePeriodChange(opt.key)}
                      className={cn(
                        "min-h-10 md:min-h-8 rounded-md px-3 text-xs font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--acento)]",
                        active
                          ? "bg-[var(--acento)] text-[var(--on-acento)]"
                          : "text-[var(--text-muted)] hover:text-[var(--text)]",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <Button
                variant="secondary"
                size="sm"
                onClick={handleRefresh}
                disabled={isRefreshing}
                aria-busy={isRefreshing}
              >
                <RefreshCw
                  className={cn("h-4 w-4", isRefreshing && "animate-spin")}
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>{isRefreshing ? "Atualizando" : "Atualizar"}</span>
              </Button>
            </div>
          </div>
        ) : null}

        {refreshError ? (
          <p role="alert" className="text-xs text-[var(--text-out)]">
            {refreshError}
          </p>
        ) : null}
      </div>
    </header>
  );
}
