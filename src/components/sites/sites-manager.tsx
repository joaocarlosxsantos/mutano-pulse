"use client";

import {
  Activity,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import {
  buildIntegrationSnippets,
  SITE_COLOR_TOKENS,
  type SiteAdminView,
  type SiteColorToken,
} from "@/lib/site-snippets";
import {
  createSiteAction,
  rotateSiteIngestKeyAction,
  type SiteConnectionTestSummary,
  testSiteConnectionAction,
  toggleSiteActiveAction,
  updateSiteAction,
} from "@/server/actions/sites";

export interface SitesManagerProps {
  initialSites: SiteAdminView[];
  pulseOrigin: string;
  dbUnavailable?: boolean;
}

interface SiteFormState {
  name: string;
  slug: string;
  baseUrl: string;
  colorToken: SiteColorToken;
  access: boolean;
  health: boolean;
  users: boolean;
  productMetrics: boolean;
  allowedOriginsText: string;
  routeMode: "auto" | "allowlist";
  routeAllowlistText: string;
  healthUrl: string;
  healthExpectedStatus: string;
  snapshotUrl: string;
  snapshotSecret: string;
  clearSnapshotSecret: boolean;
  sortOrder: string;
}

type SnippetTab = "html" | "next" | "snapshot";

const COLOR_TOKEN_LABELS: Record<SiteColorToken, { label: string; dotClass: string }> = {
  accent: { label: "Acento", dotClass: "bg-[var(--acento)]" },
  info: { label: "Info", dotClass: "bg-[var(--text-info)]" },
  warn: { label: "Alerta", dotClass: "bg-[var(--text-warn)]" },
  ok: { label: "OK", dotClass: "bg-[var(--text-in)]" },
  danger: { label: "Crítico", dotClass: "bg-[var(--text-out)]" },
  neutral: { label: "Neutro", dotClass: "bg-[var(--text-muted)]" },
};

function slugifyName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function createEmptyFormState(): SiteFormState {
  return {
    name: "",
    slug: "",
    baseUrl: "",
    colorToken: "accent",
    access: true,
    health: true,
    users: false,
    productMetrics: false,
    allowedOriginsText: "",
    routeMode: "auto",
    routeAllowlistText: "",
    healthUrl: "",
    healthExpectedStatus: "200",
    snapshotUrl: "",
    snapshotSecret: "",
    clearSnapshotSecret: false,
    sortOrder: "0",
  };
}

function siteToFormState(site: SiteAdminView): SiteFormState {
  return {
    name: site.name,
    slug: site.slug,
    baseUrl: site.baseUrl,
    colorToken: site.colorToken,
    access: site.capabilities.access,
    health: site.capabilities.health,
    users: site.capabilities.users,
    productMetrics: site.capabilities.productMetrics,
    allowedOriginsText: site.allowedOrigins.join("\n"),
    routeMode: site.routeMode,
    routeAllowlistText: site.routeAllowlist.join("\n"),
    healthUrl: site.healthUrl ?? "",
    healthExpectedStatus: String(site.healthExpectedStatus),
    snapshotUrl: site.snapshotUrl ?? "",
    snapshotSecret: "",
    clearSnapshotSecret: false,
    sortOrder: String(site.sortOrder),
  };
}

function extractOriginPreview(rawBaseUrl: string): string | null {
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function SitesManager({
  initialSites,
  pulseOrigin,
  dbUnavailable = false,
}: SitesManagerProps) {
  const [sites, setSites] = useState<SiteAdminView[]>(initialSites);
  const [formOpen, setFormOpen] = useState(false);
  const [editingSite, setEditingSite] = useState<SiteAdminView | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [formState, setFormState] = useState<SiteFormState>(createEmptyFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [snippetSite, setSnippetSite] = useState<SiteAdminView | null>(null);
  const [snippetTab, setSnippetTab] = useState<SnippetTab>("html");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [globalFeedback, setGlobalFeedback] = useState<{
    tone: "ok" | "error";
    message: string;
  } | null>(null);

  const [testResults, setTestResults] = useState<
    Record<
      string,
      | { status: "loading" }
      | { status: "done"; ok: boolean; summary?: SiteConnectionTestSummary; error?: string }
    >
  >({});

  const [isSaving, startSaveTransition] = useTransition();
  const [busySiteId, setBusySiteId] = useState<string | null>(null);

  const formDialogTitleId = useId();
  const snippetDialogTitleId = useId();

  useEffect(() => {
    if (!formOpen && !snippetSite) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (snippetSite) {
          setSnippetSite(null);
        } else if (formOpen && !isSaving) {
          setFormOpen(false);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [formOpen, snippetSite, isSaving]);

  const activeCount = useMemo(
    () => sites.filter((site) => site.active).length,
    [sites],
  );

  const originPreview = useMemo(
    () => extractOriginPreview(formState.baseUrl),
    [formState.baseUrl],
  );

  const allowedOriginsHint = originPreview
    ? formState.access
      ? `Uma origem por linha. Se vazio e Acessos estiver marcado, usa ${originPreview}.`
      : "Uma origem por linha. Preenchimento automático só ocorre com Acessos marcado."
    : "Uma origem por linha. Se vazio, usa a origem da URL base quando Acessos estiver marcado.";

  const healthUrlHint = originPreview
    ? formState.health
      ? `Se vazio e Saúde estiver marcado, usa ${originPreview}/api/health.`
      : "Preenchimento automático só ocorre com Saúde marcado."
    : "Se vazio, usa <origem>/api/health quando Saúde estiver marcado.";

  const snapshotUrlHint = originPreview
    ? formState.users || formState.productMetrics
      ? `Se vazio e Usuários ou Métricas estiver marcado, usa ${originPreview}/api/pulse/snapshot.`
      : "Preenchimento automático só ocorre com Usuários ou Métricas marcado."
    : "Se vazio, usa <origem>/api/pulse/snapshot quando Usuários ou Métricas estiver marcado.";

  function openCreateModal() {
    setEditingSite(null);
    setSlugTouched(false);
    setFormState(createEmptyFormState());
    setFormError(null);
    setFieldErrors({});
    setFormOpen(true);
  }

  function openEditModal(site: SiteAdminView) {
    setEditingSite(site);
    setSlugTouched(true);
    setFormState(siteToFormState(site));
    setFormError(null);
    setFieldErrors({});
    setFormOpen(true);
  }

  function handleNameChange(value: string) {
    setFormState((prev) => ({
      ...prev,
      name: value,
      slug: !editingSite && !slugTouched ? slugifyName(value) : prev.slug,
    }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const payload = {
      name: formState.name,
      slug: formState.slug,
      baseUrl: formState.baseUrl,
      colorToken: formState.colorToken,
      capabilities: {
        access: formState.access,
        health: formState.health,
        users: formState.users,
        productMetrics: formState.productMetrics,
      },
      allowedOrigins: splitLines(formState.allowedOriginsText),
      routeMode: formState.routeMode,
      routeAllowlist: splitLines(formState.routeAllowlistText),
      healthUrl: formState.healthUrl,
      healthExpectedStatus: formState.healthExpectedStatus,
      snapshotUrl: formState.snapshotUrl,
      snapshotSecret: formState.snapshotSecret,
      clearSnapshotSecret: editingSite ? formState.clearSnapshotSecret : false,
      sortOrder: formState.sortOrder,
    };

    startSaveTransition(async () => {
      const result = editingSite
        ? await updateSiteAction(editingSite.id, payload)
        : await createSiteAction(payload);

      if (!result.ok || !result.data) {
        setFormError(result.error ?? "Não foi possível salvar o site.");
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }

      const saved = result.data;
      setSites((prev) => {
        const exists = prev.some((item) => item.id === saved.id);
        const next = exists
          ? prev.map((item) => (item.id === saved.id ? saved : item))
          : [...prev, saved];
        return [...next].sort((a, b) => a.sortOrder - b.sortOrder);
      });

      setFormOpen(false);
      setGlobalFeedback({
        tone: "ok",
        message: editingSite
          ? `Site "${saved.name}" atualizado com sucesso.`
          : `Site "${saved.name}" cadastrado com sucesso.`,
      });
    });
  }

  async function handleToggleActive(site: SiteAdminView) {
    setBusySiteId(site.id);
    setGlobalFeedback(null);
    try {
      const result = await toggleSiteActiveAction(site.id, !site.active);
      if (!result.ok || !result.data) {
        setGlobalFeedback({
          tone: "error",
          message: result.error ?? "Falha ao alterar status do site.",
        });
        return;
      }
      const updated = result.data;
      setSites((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setGlobalFeedback({
        tone: "ok",
        message: updated.active
          ? `Site "${updated.name}" ativado.`
          : `Site "${updated.name}" desativado.`,
      });
    } finally {
      setBusySiteId(null);
    }
  }

  async function handleRotateKey(site: SiteAdminView) {
    const confirmed = window.confirm(
      `Rotacionar a chave pública de "${site.name}"? A chave anterior deixará de aceitar novos pageviews imediatamente.`,
    );
    if (!confirmed) return;

    setBusySiteId(site.id);
    setGlobalFeedback(null);
    try {
      const result = await rotateSiteIngestKeyAction(site.id);
      if (!result.ok || !result.data) {
        setGlobalFeedback({
          tone: "error",
          message: result.error ?? "Falha ao rotacionar a chave pública.",
        });
        return;
      }
      const updated = result.data;
      setSites((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      if (snippetSite?.id === updated.id) {
        setSnippetSite(updated);
      }
      setGlobalFeedback({
        tone: "ok",
        message: `Chave pública de "${updated.name}" rotacionada. Atualize o snippet no site.`,
      });
    } finally {
      setBusySiteId(null);
    }
  }

  async function handleTestConnection(site: SiteAdminView) {
    setTestResults((prev) => ({
      ...prev,
      [site.id]: { status: "loading" },
    }));

    const result = await testSiteConnectionAction(site.id);
    if (!result.ok || !result.data) {
      setTestResults((prev) => ({
        ...prev,
        [site.id]: {
          status: "done",
          ok: false,
          error: result.error ?? "Falha ao testar conexão.",
        },
      }));
      return;
    }

    const healthOk = result.data.health ? result.data.health.ok : true;
    const snapOk = result.data.snapshot ? result.data.snapshot.ok : true;

    setTestResults((prev) => ({
      ...prev,
      [site.id]: {
        status: "done",
        ok: healthOk && snapOk,
        summary: result.data,
      },
    }));
  }

  async function handleCopy(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 2000);
    } catch {
      setGlobalFeedback({
        tone: "error",
        message: "Não foi possível copiar para a área de transferência.",
      });
    }
  }

  const activeSnippets = snippetSite
    ? buildIntegrationSnippets(snippetSite, pulseOrigin)
    : null;

  return (
    <div className="space-y-6">
      {dbUnavailable ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--text-warn)]/40 bg-[var(--surface)] px-4 py-3 text-sm text-[var(--text-warn)]"
        >
          Banco de dados indisponível no momento. Exibindo estado vazio; tente
          recarregar após verificar `DATABASE_URL`.
        </div>
      ) : null}

      {globalFeedback ? (
        <div
          role={globalFeedback.tone === "error" ? "alert" : "status"}
          className={cn(
            "flex min-w-0 items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
            globalFeedback.tone === "error"
              ? "border-[var(--text-out)]/40 bg-[var(--surface)] text-[var(--text-out)]"
              : "border-[var(--text-in)]/40 bg-[var(--surface)] text-[var(--text-in)]",
          )}
        >
          <span className="min-w-0 break-words">{globalFeedback.message}</span>
          <button
            type="button"
            onClick={() => setGlobalFeedback(null)}
            aria-label="Fechar aviso"
            className="min-h-11 min-w-11 md:min-h-9 md:min-w-9 inline-flex shrink-0 items-center justify-center rounded-lg hover:bg-[var(--surface-2)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <Card>
        <CardHeader
          title="Sites monitorados"
          description={`${activeCount} ativo(s) de ${sites.length} cadastrado(s). Configure origens permitidas, health check e snapshot por site.`}
          action={
            <Button
              variant="cta"
              size="md"
              onClick={openCreateModal}
              disabled={dbUnavailable}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Novo site</span>
            </Button>
          }
        />

        {sites.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-2)] p-8 text-center">
            <Globe
              className="mx-auto h-8 w-8 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-[var(--text)]">
              Nenhum site cadastrado ainda
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Cadastre o primeiro projeto para gerar a chave pública de ingestão
              e os snippets de conexão.
            </p>
            <div className="mt-4">
              <Button
                variant="primary"
                size="md"
                onClick={openCreateModal}
                disabled={dbUnavailable}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Cadastrar primeiro site</span>
              </Button>
            </div>
          </div>
        ) : (
          <ul className="space-y-4">
            {sites.map((site) => {
              const tokenInfo = COLOR_TOKEN_LABELS[site.colorToken];
              const testState = testResults[site.id];
              const isBusy = busySiteId === site.id;

              return (
                <li
                  key={site.id}
                  className={cn(
                    "min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 transition-colors",
                    !site.active && "opacity-75",
                  )}
                >
                  <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 space-y-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "h-2.5 w-2.5 shrink-0 rounded-full",
                            tokenInfo.dotClass,
                          )}
                          aria-hidden="true"
                        />
                        <h3 className="truncate text-base font-semibold text-[var(--text)]">
                          {site.name}
                        </h3>
                        <span className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-xs text-[var(--text-muted)]">
                          {site.slug}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-xs font-medium",
                            site.active
                              ? "bg-[var(--surface)] text-[var(--text-in)]"
                              : "bg-[var(--surface)] text-[var(--text-muted)]",
                          )}
                        >
                          {site.active ? "Ativo" : "Inativo"}
                        </span>
                        <span className="tnum text-xs text-[var(--text-muted)]">
                          Ordem {site.sortOrder}
                        </span>
                      </div>

                      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                        <a
                          href={site.baseUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-w-0 items-center gap-1 font-mono text-[var(--text)] underline-offset-4 hover:underline"
                        >
                          <span className="truncate">{site.baseUrl}</span>
                          <ExternalLink
                            className="h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        </a>
                        <span>
                          Rotas:{" "}
                          <strong className="font-medium text-[var(--text)]">
                            {site.routeMode === "allowlist"
                              ? `Allowlist (${site.routeAllowlist.length})`
                              : "Automático"}
                          </strong>
                        </span>
                        <span>
                          Segredo snapshot:{" "}
                          <strong
                            className={cn(
                              "font-medium",
                              site.hasSnapshotSecret
                                ? "text-[var(--text-in)]"
                                : "text-[var(--text-muted)]",
                            )}
                          >
                            {site.hasSnapshotSecret
                              ? "Configurado"
                              : "Não configurado"}
                          </strong>
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {site.capabilities.access ? (
                          <span className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--text)]">
                            Acessos
                          </span>
                        ) : null}
                        {site.capabilities.health ? (
                          <span className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--text)]">
                            Saúde
                          </span>
                        ) : null}
                        {site.capabilities.users ? (
                          <span className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--text)]">
                            Usuários
                          </span>
                        ) : null}
                        {site.capabilities.productMetrics ? (
                          <span className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--text)]">
                            Métricas
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openEditModal(site)}
                        disabled={isBusy}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Editar</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleTestConnection(site)}
                        disabled={isBusy || testState?.status === "loading"}
                      >
                        <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {testState?.status === "loading"
                            ? "Testando..."
                            : "Testar conexão"}
                        </span>
                      </Button>

                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSnippetTab("html");
                          setSnippetSite(site);
                        }}
                        disabled={isBusy}
                      >
                        <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Snippet</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRotateKey(site)}
                        disabled={isBusy}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Rotacionar chave</span>
                      </Button>

                      <Button
                        variant={site.active ? "ghost" : "outline"}
                        size="sm"
                        onClick={() => handleToggleActive(site)}
                        disabled={isBusy}
                      >
                        <Power className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{site.active ? "Desativar" : "Ativar"}</span>
                      </Button>
                    </div>
                  </div>

                  {testState && testState.status === "done" ? (
                    <div
                      role={testState.ok ? "status" : "alert"}
                      className={cn(
                        "tnum mt-3 rounded-lg border px-3 py-2 text-xs",
                        testState.ok
                          ? "border-[var(--text-in)]/40 bg-[var(--surface)] text-[var(--text-in)]"
                          : "border-[var(--text-out)]/40 bg-[var(--surface)] text-[var(--text-out)]",
                      )}
                    >
                      {testState.error ? (
                        <span>{testState.error}</span>
                      ) : (
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {testState.summary?.health ? (
                            <span>
                              Health:{" "}
                              {testState.summary.health.ok ? "OK" : "Falha"}
                              {testState.summary.health.statusCode !== null
                                ? ` (HTTP ${testState.summary.health.statusCode})`
                                : ""}{" "}
                              · {testState.summary.health.latencyMs}ms
                              {testState.summary.health.errorCode
                                ? ` · ${testState.summary.health.errorCode}`
                                : ""}
                            </span>
                          ) : null}
                          {testState.summary?.snapshot ? (
                            <span>
                              Snapshot:{" "}
                              {testState.summary.snapshot.ok ? "OK" : "Falha"}
                              {testState.summary.snapshot.latencyMs !== null
                                ? ` · ${testState.summary.snapshot.latencyMs}ms`
                                : ""}
                              {testState.summary.snapshot.errorCode
                                ? ` · ${testState.summary.snapshot.errorCode}`
                                : ""}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {formOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={formDialogTitleId}
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id={formDialogTitleId}
                  className="text-lg font-semibold tracking-tight text-[var(--text)]"
                >
                  {editingSite ? `Editar ${editingSite.name}` : "Novo site"}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  URLs externas exigem HTTPS público (anti-SSRF). Segredos são
                  cifrados e nunca retornam para o navegador.
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Fechar formulário"
                onClick={() => setFormOpen(false)}
                disabled={isSaving}
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </div>

            {formError ? (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-[var(--text-out)]/40 bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text-out)]"
              >
                {formError}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Nome" htmlFor="site-name" error={fieldErrors.name}>
                  <Input
                    id="site-name"
                    value={formState.name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="Nome do site"
                    required
                    maxLength={80}
                  />
                </Field>

                <Field
                  label="Slug"
                  htmlFor="site-slug"
                  hint="Letras minúsculas, números e hífens."
                  error={fieldErrors.slug}
                >
                  <Input
                    id="site-slug"
                    value={formState.slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setFormState((prev) => ({ ...prev, slug: e.target.value }));
                    }}
                    placeholder="meu-site"
                    required
                    maxLength={48}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field
                  label="URL base"
                  htmlFor="site-base-url"
                  className="sm:col-span-2"
                  error={fieldErrors.baseUrl}
                >
                  <Input
                    id="site-base-url"
                    type="url"
                    value={formState.baseUrl}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, baseUrl: e.target.value }))
                    }
                    placeholder="https://..."
                    required
                  />
                </Field>

                <Field
                  label="Ordem"
                  htmlFor="site-sort-order"
                  error={fieldErrors.sortOrder}
                >
                  <Input
                    id="site-sort-order"
                    type="number"
                    min={0}
                    value={formState.sortOrder}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        sortOrder: e.target.value,
                      }))
                    }
                    className="tnum"
                  />
                </Field>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-medium text-[var(--text)]">
                  Cor semântica no painel
                </span>
                <div className="flex flex-wrap gap-2">
                  {SITE_COLOR_TOKENS.map((token) => {
                    const meta = COLOR_TOKEN_LABELS[token];
                    const selected = formState.colorToken === token;
                    return (
                      <button
                        key={token}
                        type="button"
                        onClick={() =>
                          setFormState((prev) => ({ ...prev, colorToken: token }))
                        }
                        aria-pressed={selected}
                        className={cn(
                          "min-h-11 md:min-h-9 inline-flex items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer",
                          selected
                            ? "border-[var(--acento)] bg-[var(--surface-2)] text-[var(--text)]"
                            : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-2)]",
                        )}
                      >
                        <span
                          className={cn("h-2.5 w-2.5 rounded-full", meta.dotClass)}
                          aria-hidden="true"
                        />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-medium text-[var(--text)]">
                  Capacidades do site
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      ["access", "Acessos"],
                      ["health", "Saúde"],
                      ["users", "Usuários"],
                      ["productMetrics", "Métricas"],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="min-h-11 md:min-h-9 flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-medium text-[var(--text)]"
                    >
                      <input
                        type="checkbox"
                        checked={formState[key]}
                        onChange={(e) =>
                          setFormState((prev) => ({
                            ...prev,
                            [key]: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 accent-[var(--acento)]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <Field
                label="Origens permitidas (CORS)"
                htmlFor="site-allowed-origins"
                hint={allowedOriginsHint}
                error={fieldErrors.allowedOrigins}
              >
                <textarea
                  id="site-allowed-origins"
                  rows={2}
                  value={formState.allowedOriginsText}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      allowedOriginsText: e.target.value,
                    }))
                  }
                  placeholder={originPreview ?? "https://..."}
                  className="w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 font-mono text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--acento)]"
                />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="Modo de rotas"
                  htmlFor="site-route-mode"
                  error={fieldErrors.routeMode}
                >
                  <select
                    id="site-route-mode"
                    value={formState.routeMode}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        routeMode:
                          e.target.value === "allowlist" ? "allowlist" : "auto",
                      }))
                    }
                    className="min-h-11 md:min-h-9 w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--acento)]"
                  >
                    <option value="auto">Automático (normaliza IDs para :id)</option>
                    <option value="allowlist">Allowlist explícita</option>
                  </select>
                </Field>

                <Field
                  label="Status esperado no health"
                  htmlFor="site-health-status"
                  error={fieldErrors.healthExpectedStatus}
                >
                  <Input
                    id="site-health-status"
                    type="number"
                    min={100}
                    max={599}
                    value={formState.healthExpectedStatus}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        healthExpectedStatus: e.target.value,
                      }))
                    }
                    className="tnum"
                  />
                </Field>
              </div>

              {formState.routeMode === "allowlist" ? (
                <Field
                  label="Allowlist de rotas"
                  htmlFor="site-route-allowlist"
                  hint="Uma rota por linha começando com / (ex.: /painel, /item/:id)."
                  error={fieldErrors.routeAllowlist}
                >
                  <textarea
                    id="site-route-allowlist"
                    rows={3}
                    value={formState.routeAllowlistText}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        routeAllowlistText: e.target.value,
                      }))
                    }
                    placeholder={"/\n/painel\n/item/:id"}
                    className="w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 font-mono text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--acento)]"
                  />
                </Field>
              ) : null}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="URL de health check"
                  htmlFor="site-health-url"
                  hint={healthUrlHint}
                  error={fieldErrors.healthUrl}
                >
                  <Input
                    id="site-health-url"
                    type="url"
                    value={formState.healthUrl}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        healthUrl: e.target.value,
                      }))
                    }
                    placeholder={
                      originPreview
                        ? `${originPreview}/api/health`
                        : "https://.../api/health"
                    }
                  />
                </Field>

                <Field
                  label="URL de snapshot"
                  htmlFor="site-snapshot-url"
                  hint={snapshotUrlHint}
                  error={fieldErrors.snapshotUrl}
                >
                  <Input
                    id="site-snapshot-url"
                    type="url"
                    value={formState.snapshotUrl}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        snapshotUrl: e.target.value,
                      }))
                    }
                    placeholder={
                      originPreview
                        ? `${originPreview}/api/pulse/snapshot`
                        : "https://.../api/pulse/snapshot"
                    }
                  />
                </Field>
              </div>

              <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    Segredo Bearer do Snapshot (write-only)
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs font-medium",
                      editingSite?.hasSnapshotSecret
                        ? "bg-[var(--surface)] text-[var(--text-in)]"
                        : "bg-[var(--surface)] text-[var(--text-muted)]",
                    )}
                  >
                    {editingSite?.hasSnapshotSecret
                      ? "Configurado"
                      : "Não configurado"}
                  </span>
                </div>

                <Field
                  label={
                    editingSite?.hasSnapshotSecret
                      ? "Substituir segredo atual"
                      : "Novo segredo (16 a 256 caracteres)"
                  }
                  htmlFor="site-snapshot-secret"
                  hint={
                    editingSite?.hasSnapshotSecret
                      ? "Deixe vazio para preservar o segredo atual."
                      : "Opcional. Usado apenas no servidor ao buscar o snapshot."
                  }
                  error={fieldErrors.snapshotSecret}
                >
                  <Input
                    id="site-snapshot-secret"
                    type="password"
                    autoComplete="new-password"
                    value={formState.snapshotSecret}
                    disabled={formState.clearSnapshotSecret}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        snapshotSecret: e.target.value,
                      }))
                    }
                    placeholder="••••••••••••••••"
                  />
                </Field>

                {editingSite?.hasSnapshotSecret ? (
                  <label className="min-h-11 md:min-h-9 flex cursor-pointer items-center gap-2 text-xs text-[var(--text-out)]">
                    <input
                      type="checkbox"
                      checked={formState.clearSnapshotSecret}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          clearSnapshotSecret: e.target.checked,
                          snapshotSecret: e.target.checked
                            ? ""
                            : prev.snapshotSecret,
                        }))
                      }
                      className="h-4 w-4 accent-[var(--text-out)]"
                    />
                    <span>Remover segredo atual ao salvar</span>
                  </label>
                ) : null}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => setFormOpen(false)}
                  disabled={isSaving}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="cta" size="md" disabled={isSaving}>
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>{isSaving ? "Salvando..." : "Salvar site"}</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {snippetSite && activeSnippets ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={snippetDialogTitleId}
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id={snippetDialogTitleId}
                  className="text-lg font-semibold text-[var(--text)]"
                >
                  Como conectar {snippetSite.name}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Use o snippet HTML em sites estáticos ou o proxy same-origin em
                  apps Next.js com CSP estrito.
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Fechar modal de snippet"
                onClick={() => setSnippetSite(null)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="mb-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="block text-xs font-medium text-[var(--text-muted)]">
                    Chave pública de ingestão (`public_ingest_key`)
                  </span>
                  <code className="block truncate font-mono text-sm text-[var(--text)]">
                    {activeSnippets.publicIngestKey}
                  </code>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    handleCopy(activeSnippets.publicIngestKey, "key")
                  }
                >
                  {copiedId === "key" ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedId === "key" ? "Copiado" : "Copiar chave"}</span>
                </Button>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Opções de integração"
              className="mb-4 flex flex-wrap gap-2"
            >
              {(
                [
                  ["html", "Snippet HTML"],
                  ["next", "Proxy Next.js (CSP)"],
                  ["snapshot", "Contrato Snapshot"],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={snippetTab === tabKey}
                  onClick={() => setSnippetTab(tabKey)}
                  className={cn(
                    "min-h-11 md:min-h-9 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer",
                    snippetTab === tabKey
                      ? "border-[var(--acento)] bg-[var(--surface-2)] text-[var(--text)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-2)]",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {snippetTab === "html" ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    Cole antes de `&lt;/body&gt;`
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      handleCopy(activeSnippets.htmlSnippet, "html")
                    }
                  >
                    {copiedId === "html" ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedId === "html" ? "Copiado" : "Copiar"}</span>
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 font-mono text-xs text-[var(--text)]">
                  <code>{activeSnippets.htmlSnippet}</code>
                </pre>
              </div>
            ) : null}

            {snippetTab === "next" ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-muted)]">
                      1. Proxy same-origin (`POST /api/pulse/hit`)
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        handleCopy(activeSnippets.nextProxySnippet, "next-proxy")
                      }
                    >
                      {copiedId === "next-proxy" ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {copiedId === "next-proxy" ? "Copiado" : "Copiar"}
                      </span>
                    </Button>
                  </div>
                  <pre className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 font-mono text-xs text-[var(--text)]">
                    <code>{activeSnippets.nextProxySnippet}</code>
                  </pre>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-muted)]">
                      2. Componente `&lt;PulseTracker /&gt;`
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        handleCopy(
                          activeSnippets.nextTrackerSnippet,
                          "next-tracker",
                        )
                      }
                    >
                      {copiedId === "next-tracker" ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {copiedId === "next-tracker" ? "Copiado" : "Copiar"}
                      </span>
                    </Button>
                  </div>
                  <pre className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 font-mono text-xs text-[var(--text)]">
                    <code>{activeSnippets.nextTrackerSnippet}</code>
                  </pre>
                </div>
              </div>
            ) : null}

            {snippetTab === "snapshot" ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    Contrato `GET /api/pulse/snapshot` (`PulseProductSnapshotV1`)
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      handleCopy(
                        activeSnippets.snapshotContractSnippet,
                        "snapshot",
                      )
                    }
                  >
                    {copiedId === "snapshot" ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {copiedId === "snapshot" ? "Copiado" : "Copiar"}
                    </span>
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 font-mono text-xs text-[var(--text)]">
                  <code>{activeSnippets.snapshotContractSnippet}</code>
                </pre>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
