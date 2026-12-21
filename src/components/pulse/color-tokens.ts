"use client";

import { useSyncExternalStore } from "react";
import type { SiteColorToken } from "@/lib/site-snippets";
import type { SiteHealthStatus } from "@/server/dashboard/metrics";

const emptySubscribe = () => () => {};

export function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

const COLOR_TOKEN_VARS: Record<SiteColorToken, string> = {
  accent: "var(--acento)",
  info: "var(--text-info)",
  warn: "var(--text-warn)",
  ok: "var(--text-in)",
  danger: "var(--text-out)",
  neutral: "var(--text-muted)",
};

export function getSiteColorVar(token: SiteColorToken): string {
  return COLOR_TOKEN_VARS[token] ?? "var(--acento)";
}

export const SITE_STATUS_META: Record<
  SiteHealthStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  online: {
    label: "Online",
    dotClass: "bg-[var(--text-in)]",
    badgeClass: "bg-[var(--surface-2)] text-[var(--text-in)]",
  },
  degraded: {
    label: "Degradado",
    dotClass: "bg-[var(--text-warn)]",
    badgeClass: "bg-[var(--surface-2)] text-[var(--text-warn)]",
  },
  offline: {
    label: "Offline",
    dotClass: "bg-[var(--text-out)]",
    badgeClass: "bg-[var(--surface-2)] text-[var(--text-out)]",
  },
  unconfigured: {
    label: "Sem health",
    dotClass: "bg-[var(--text-muted)]",
    badgeClass: "bg-[var(--surface-2)] text-[var(--text-muted)]",
  },
};

export function formatShortDayPtBr(dayKey: string): string {
  const parts = dayKey.slice(0, 10).split("-");
  if (parts.length !== 3) return dayKey;
  return `${parts[2]}/${parts[1]}`;
}
