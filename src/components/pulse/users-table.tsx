"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import type { PulseProductSnapshotV1 } from "@/lib/pulse-snapshot";

const PAGE_SIZE = 15;

type UserListData = NonNullable<PulseProductSnapshotV1["userList"]>;
type BadgeTone = "info" | "accent" | "warn" | "ok" | "neutral";

const BADGE_CLASSES: Record<BadgeTone, string> = {
  info: "bg-[var(--surface-2)] text-[var(--text-info)] border-[var(--border)]",
  accent: "bg-[var(--surface-2)] text-[var(--acento)] border-[var(--border)]",
  warn: "bg-[var(--surface-2)] text-[var(--text-warn)] border-[var(--border)]",
  ok: "bg-[var(--surface-2)] text-[var(--text-in)] border-[var(--border)]",
  neutral:
    "bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]",
};

function formatDatePtBr(iso: string | null): string {
  if (!iso) return "Nunca";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

export function UsersTable({ userList }: { userList: UserListData }) {
  const [search, setSearch] = useState("");
  const [segmentFilter, setSegmentFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [page, setPage] = useState(1);

  const segmentOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of userList.items) {
      if (item.segmentLabel) set.add(item.segmentLabel);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [userList.items]);

  const statusOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of userList.items) {
      if (item.statusLabel) set.add(item.statusLabel);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [userList.items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return userList.items.filter((item) => {
      if (q) {
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesEmail = item.email?.toLowerCase().includes(q) ?? false;
        if (!matchesName && !matchesEmail) return false;
      }
      if (segmentFilter !== "all" && item.segmentLabel !== segmentFilter) {
        return false;
      }
      if (statusFilter !== "all" && item.statusLabel !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [userList.items, search, segmentFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const clearFilters = () => {
    setSearch("");
    setSegmentFilter("all");
    setStatusFilter("all");
    setPage(1);
  };

  return (
    <Card>
      <CardHeader
        title="Usuários"
        description={`${userList.items.length} registros carregados${userList.truncated ? ` (exibindo os ${userList.limit} mais recentes)` : ""}`}
      />

      {userList.loadError ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--text-out)]/40 bg-[var(--surface-2)] p-4 text-sm text-[var(--text-out)]"
        >
          Não foi possível carregar a lista de usuários neste snapshot.
        </div>
      ) : userList.items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-6 text-center text-sm text-[var(--text-muted)]">
          Nenhum usuário cadastrado neste site ainda.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1 sm:min-w-56">
              <label htmlFor="pulse-users-search" className="sr-only">
                Buscar usuário por nome ou e-mail
              </label>
              <Input
                id="pulse-users-search"
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar por nome ou e-mail"
              />
            </div>

            {segmentOptions.length > 0 ? (
              <div className="min-w-0">
                <label htmlFor="pulse-users-segment" className="sr-only">
                  Filtrar por segmento
                </label>
                <select
                  id="pulse-users-segment"
                  value={segmentFilter}
                  onChange={(e) => {
                    setSegmentFilter(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-11 md:min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--acento)]"
                >
                  <option value="all">Todos os perfis</option>
                  {segmentOptions.map((seg) => (
                    <option key={seg} value={seg}>
                      {seg}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {statusOptions.length > 0 ? (
              <div
                role="group"
                aria-label="Filtrar por status"
                className="flex flex-wrap items-center gap-1.5"
              >
                <button
                  type="button"
                  aria-pressed={statusFilter === "all"}
                  onClick={() => {
                    setStatusFilter("all");
                    setPage(1);
                  }}
                  className={cn(
                    "min-h-11 md:min-h-9 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 cursor-pointer",
                    statusFilter === "all"
                      ? "border-transparent bg-[var(--acento)] text-[var(--on-acento)]"
                      : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)]",
                  )}
                >
                  Todos
                </button>
                {statusOptions.map((st) => (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={statusFilter === st}
                    onClick={() => {
                      setStatusFilter(st);
                      setPage(1);
                    }}
                    className={cn(
                      "min-h-11 md:min-h-9 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 cursor-pointer",
                      statusFilter === st
                        ? "border-transparent bg-[var(--acento)] text-[var(--on-acento)]"
                        : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)]",
                    )}
                  >
                    {st}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-6 text-center">
              <p className="text-sm text-[var(--text-muted)]">
                Nenhum usuário encontrado com os filtros atuais.
              </p>
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Limpar filtros
              </Button>
            </div>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {pageItems.map((user) => (
                  <div
                    key={user.id}
                    className="min-w-0 space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3.5"
                  >
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--text)]">
                          {user.name}
                        </p>
                        {user.email ? (
                          <p className="truncate font-mono text-xs text-[var(--text-muted)]">
                            {user.email}
                          </p>
                        ) : null}
                      </div>
                      {user.statusLabel ? (
                        <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--text)]">
                          {user.statusLabel}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {user.segmentLabel ? (
                        <span className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--text-muted)]">
                          {user.segmentLabel}
                        </span>
                      ) : null}
                      {user.badges?.map((b, idx) => (
                        <span
                          key={`${user.id}-b-${idx}`}
                          className={cn(
                            "rounded-md border px-2 py-0.5 text-xs font-medium",
                            BADGE_CLASSES[b.tone ?? "neutral"],
                          )}
                        >
                          {b.label}
                        </span>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                      <span>{user.activitySummary ?? "—"}</span>
                      <span className="tnum font-mono">
                        Último acesso: {formatDatePtBr(user.lastLoginAt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-xs text-[var(--text-muted)]">
                      <th className="py-2.5 pr-4 font-medium">Usuário</th>
                      <th className="py-2.5 pr-4 font-medium">Perfil / Status</th>
                      <th className="py-2.5 pr-4 font-medium">Atividade</th>
                      <th className="py-2.5 pr-4 font-medium">Cadastro</th>
                      <th className="py-2.5 font-medium">Último acesso</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {pageItems.map((user) => (
                      <tr key={user.id} className="align-top transition-colors duration-150 hover:bg-[var(--surface-2)]/50">
                        <td className="py-3 pr-4">
                          <div className="font-medium text-[var(--text)]">
                            {user.name}
                          </div>
                          {user.email ? (
                            <div className="font-mono text-xs text-[var(--text-muted)]">
                              {user.email}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex flex-wrap gap-1.5">
                            {user.statusLabel ? (
                              <span className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 text-xs font-medium">
                                {user.statusLabel}
                              </span>
                            ) : null}
                            {user.segmentLabel ? (
                              <span className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 text-xs text-[var(--text-muted)]">
                                {user.segmentLabel}
                              </span>
                            ) : null}
                            {user.badges?.map((b, idx) => (
                              <span
                                key={`${user.id}-tb-${idx}`}
                                className={cn(
                                  "rounded-md border px-2 py-0.5 text-xs font-medium",
                                  BADGE_CLASSES[b.tone ?? "neutral"],
                                )}
                              >
                                {b.label}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-xs text-[var(--text-muted)]">
                          {user.activitySummary ?? "—"}
                        </td>
                        <td className="tnum py-3 pr-4 font-mono text-xs text-[var(--text-muted)]">
                          {formatDatePtBr(user.createdAt)}
                        </td>
                        <td className="tnum py-3 font-mono text-xs text-[var(--text-muted)]">
                          {formatDatePtBr(user.lastLoginAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-muted)]">
                <span className="tnum font-mono">
                  Página {safePage} de {totalPages} · {filtered.length} resultados
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                  >
                    Anterior
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                  >
                    Próxima
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
