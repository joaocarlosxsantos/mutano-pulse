"use client";

import {
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  KeyRound,
  Plug,
  SlidersHorizontal,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { ChangePasswordForm } from "@/app/trocar-senha/change-password-form";
import { Button, SubmitButton } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Card, CardHeader } from "@/components/ui/card";
import {
  applyTheme,
  getServerThemeSnapshot,
  getThemeSnapshot,
  subscribeTheme,
  type PulseTheme,
} from "@/lib/pulse-theme";
import {
  createMcpTokenAction,
  revokeMcpTokenAction,
  type McpTokenActionResult,
} from "@/server/actions/mcp-tokens";
import type { McpTokenRecord } from "@/server/mcp/tokens";

export type SettingsTab = "mcp" | "senha" | "geral";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]";

const TABS: ReadonlyArray<{ key: SettingsTab; label: string; icon: LucideIcon }> = [
  { key: "mcp", label: "MCP e agentes", icon: Plug },
  { key: "senha", label: "Senha e segurança", icon: KeyRound },
  { key: "geral", label: "Geral", icon: SlidersHorizontal },
];

const MCP_TOOLS: ReadonlyArray<{ name: string; description: string }> = [
  { name: "pulse_get_overview", description: "KPIs, status e incidentes de todos os sites" },
  { name: "pulse_list_sites", description: "Sites cadastrados, sem segredos" },
  { name: "pulse_get_site_details", description: "Saúde, acessos e snapshot de um site" },
  { name: "pulse_get_incidents", description: "Erros HTTP, snapshot e alertas de adoção" },
  { name: "pulse_refresh_sites", description: "Executa health check e snapshot" },
];

const LG_QUERY = "(min-width: 1024px)";

const DATE_FORMAT = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

function formatDate(value: Date | null): string {
  return value ? DATE_FORMAT.format(value) : "Nunca";
}

function subscribeLg(callback: () => void): () => void {
  const query = window.matchMedia(LG_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function getLgSnapshot(): boolean {
  return window.matchMedia(LG_QUERY).matches;
}

function getLgServerSnapshot(): boolean {
  return false;
}

function buildMcpConfig(url: string, token: string | null): string {
  return JSON.stringify(
    {
      mcpServers: {
        "mutano-pulse": {
          url,
          headers: {
            Authorization: `Bearer ${token ?? "<SEU_TOKEN_MCP>"}`,
          },
        },
      },
    },
    null,
    2,
  );
}

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function copy(key: string, text: string) {
    setError(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setCopied(null);
      setError("Não foi possível copiar. Selecione o texto e copie manualmente.");
    }
  }

  function reset() {
    setCopied(null);
    setError(null);
  }

  return { copied, error, copy, reset };
}

function CopyLabel({ copied, children }: { copied: boolean; children: string }) {
  return (
    <>
      {copied ? (
        <Check className="h-4 w-4" strokeWidth={1.5} aria-hidden />
      ) : (
        <Copy className="h-4 w-4" strokeWidth={1.5} aria-hidden />
      )}
      {copied ? "Copiado" : children}
    </>
  );
}

function SettingsCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

function StatusBadge({ positive, label }: { positive: boolean; label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] px-2 py-0.5 text-xs font-medium text-[var(--text)]">
      <span
        aria-hidden
        className={`h-1.5 w-1.5 rounded-full ${positive ? "bg-[var(--text-in)]" : "bg-[var(--text-muted)]"}`}
      />
      {label}
    </span>
  );
}

export interface SettingsShellProps {
  initialTab: SettingsTab;
  mcpUrl: string;
  tokens: McpTokenRecord[];
  tokensUnavailable: boolean;
  envTokenConfigured: boolean;
  databaseConfigured: boolean;
}

export function SettingsShell(props: SettingsShellProps) {
  const [tab, setTab] = useState<SettingsTab>(props.initialTab);
  const isDesktop = useSyncExternalStore(subscribeLg, getLgSnapshot, getLgServerSnapshot);

  function selectTab(next: SettingsTab) {
    setTab(next);
    window.history.replaceState(null, "", `?aba=${next}`);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Configurações</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Acesso à API MCP, senha de administrador e preferências.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        <div
          role="tablist"
          aria-label="Seções de configurações"
          aria-orientation={isDesktop ? "vertical" : "horizontal"}
          className="inline-flex w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-1 lg:flex lg:h-fit lg:flex-col lg:gap-1 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0"
        >
          {TABS.map((item) => {
            const selected = tab === item.key;
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                id={`tab-${item.key}`}
                aria-selected={selected}
                aria-controls={`panel-${item.key}`}
                onClick={() => selectTab(item.key)}
                className={`relative flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 text-center text-sm leading-tight transition-colors duration-150 lg:min-h-9 lg:w-full lg:flex-none lg:justify-start lg:py-2 lg:text-left ${FOCUS_RING} ${
                  selected
                    ? "border-[var(--border)] bg-[var(--surface)] font-medium text-[var(--text)] lg:bg-[var(--surface-2)]"
                    : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)] lg:hover:bg-[var(--surface-2)]/60"
                }`}
              >
                {selected && (
                  <span
                    aria-hidden
                    className="absolute inset-y-2 left-0 hidden w-0.5 rounded-full bg-[var(--acento)] lg:block"
                  />
                )}
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="min-w-0 max-w-3xl space-y-6">
          {tab === "mcp" && (
            <div role="tabpanel" id="panel-mcp" aria-labelledby="tab-mcp">
              <McpTab
                mcpUrl={props.mcpUrl}
                tokens={props.tokens}
                tokensUnavailable={props.tokensUnavailable}
              />
            </div>
          )}
          {tab === "senha" && (
            <div role="tabpanel" id="panel-senha" aria-labelledby="tab-senha">
              <SettingsCard
                title="Trocar senha"
                description="A troca encerra a sessão atual e leva para a página inicial."
              >
                <div className="max-w-md">
                  <ChangePasswordForm />
                </div>
              </SettingsCard>
            </div>
          )}
          {tab === "geral" && (
            <div role="tabpanel" id="panel-geral" aria-labelledby="tab-geral">
              <GeneralTab
                envTokenConfigured={props.envTokenConfigured}
                databaseConfigured={props.databaseConfigured}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface CreatedToken {
  token: string;
  name: string;
}

function McpTab({
  mcpUrl,
  tokens,
  tokensUnavailable,
}: {
  mcpUrl: string;
  tokens: McpTokenRecord[];
  tokensUnavailable: boolean;
}) {
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const { copied, error: copyError, copy, reset: resetCopy } = useCopy();
  const configJson = buildMcpConfig(mcpUrl, created?.token ?? null);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Tokens de acesso"
          description="Cada token dá acesso de leitura ao MCP do Pulse. O token completo aparece uma única vez."
        />
        <CreateTokenForm
          onCreated={(next) => {
            setCreated(next);
            resetCopy();
          }}
        />

        {created && (
          <div
            role="status"
            className="mt-4 space-y-3 rounded-xl border border-[var(--acento)]/40 bg-[var(--surface-2)] p-4"
          >
            <div className="space-y-1">
              <p className="text-sm font-medium">Token “{created.name}” criado</p>
              <p className="text-xs text-[var(--text-muted)]">
                Copie agora. Ele não é exibido de novo depois que você ocultar este aviso.
              </p>
            </div>
            <code className="block break-all rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-xs">
              {created.token}
            </code>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11 md:min-h-9"
                onClick={() => copy("token", created.token)}
              >
                <CopyLabel copied={copied === "token"}>Copiar token</CopyLabel>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11 md:min-h-9"
                onClick={() => copy("json", configJson)}
              >
                <CopyLabel copied={copied === "json"}>Copiar JSON pronto</CopyLabel>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11 md:min-h-9"
                onClick={() => {
                  setCreated(null);
                  resetCopy();
                }}
              >
                Ocultar
              </Button>
            </div>
          </div>
        )}

        {copyError && (
          <p role="alert" className="mt-3 text-sm text-[var(--text-out)]">
            {copyError}
          </p>
        )}

        <div className="mt-6 border-t border-[var(--border)] pt-4">
          {tokensUnavailable ? (
            <p className="text-sm text-[var(--text-muted)]">
              Não foi possível carregar os tokens agora. Tente novamente em instantes.
            </p>
          ) : tokens.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">Nenhum token criado ainda.</p>
          ) : (
            <TokenList tokens={tokens} />
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Conectar um agente"
          description="Servidor MCP por Streamable HTTP. Envie o token no cabeçalho Authorization."
        />
        <div className="space-y-6">
          <div className="space-y-2">
            <p className="text-sm font-medium">Endpoint</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <code className="min-w-0 flex-1 break-all rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 font-mono text-xs">
                {mcpUrl}
              </code>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11 shrink-0 md:min-h-9"
                onClick={() => copy("url", mcpUrl)}
              >
                <CopyLabel copied={copied === "url"}>Copiar</CopyLabel>
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Configuração</p>
            <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-2)]">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-3 py-2">
                <span className="font-mono text-xs text-[var(--text-muted)]">
                  {created ? "Com o token criado agora" : "Substitua o placeholder pelo seu token"}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11 md:min-h-9"
                  onClick={() => copy("json", configJson)}
                >
                  <CopyLabel copied={copied === "json"}>Copiar JSON</CopyLabel>
                </Button>
              </div>
              <pre className="overflow-x-auto p-3 font-mono text-xs leading-5">
                <code>{configJson}</code>
              </pre>
            </div>
            {!created && (
              <p className="text-xs text-[var(--text-muted)]">
                Gere um token acima para preencher o placeholder automaticamente.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Ferramentas</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {MCP_TOOLS.map((tool) => (
                <li
                  key={tool.name}
                  className="min-w-0 rounded-lg border border-[var(--border)] px-3 py-2"
                >
                  <p className="font-mono text-xs font-medium">{tool.name}</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">{tool.description}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>
    </div>
  );
}

function CreateTokenForm({ onCreated }: { onCreated: (created: CreatedToken) => void }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setError(null);
    startTransition(async () => {
      const result: McpTokenActionResult = await createMcpTokenAction(formData);
      if (result.ok && "token" in result) {
        onCreated({ token: result.token, name: result.name });
        form.reset();
        router.refresh();
      } else if (!result.ok) {
        setError(result.error);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4">
      <Field label="Nome do token" htmlFor="mcp-token-name" hint="Opcional. Ex.: Claude no notebook.">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            id="mcp-token-name"
            name="name"
            maxLength={80}
            placeholder="Token MCP"
            autoComplete="off"
            className="md:min-h-10 sm:flex-1"
          />
          <SubmitButton pendingLabel="Gerando…" className="min-h-11 md:min-h-10 sm:shrink-0">
            Gerar token
          </SubmitButton>
        </div>
      </Field>

      {error && (
        <p role="alert" className="mt-2 text-sm text-[var(--text-out)]">
          {error}
        </p>
      )}

      {isPending && <span className="sr-only" aria-live="polite">Gerando token…</span>}
    </form>
  );
}

function TokenList({ tokens }: { tokens: McpTokenRecord[] }) {
  return (
    <ul className="divide-y divide-[var(--border)]">
      {tokens.map((token) => (
        <TokenRow key={token.id} token={token} />
      ))}
    </ul>
  );
}

function TokenRow({ token }: { token: McpTokenRecord }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const revoked = token.revokedAt !== null;

  function handleRevoke() {
    setError(null);
    const formData = new FormData();
    formData.set("tokenId", token.id);
    startTransition(async () => {
      const result = await revokeMcpTokenAction(formData);
      if (result.ok) {
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium">{token.name}</p>
          <StatusBadge positive={!revoked} label={revoked ? "Revogado" : "Ativo"} />
        </div>
        <p className="tnum truncate font-mono text-xs text-[var(--text-muted)]">
          {token.tokenPrefix}… · criado {formatDate(token.createdAt)} · último uso {formatDate(token.lastUsedAt)}
          {revoked ? ` · revogado ${formatDate(token.revokedAt)}` : ""}
        </p>
        {error && <p role="alert" className="text-xs text-[var(--text-out)]">{error}</p>}
      </div>
      {!revoked && (
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11 shrink-0 md:min-h-9"
          disabled={isPending}
          onClick={handleRevoke}
        >
          <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          {isPending ? "Revogando…" : "Revogar"}
        </Button>
      )}
    </li>
  );
}

const THEME_OPTIONS: ReadonlyArray<{
  value: PulseTheme;
  label: string;
  description: string;
  background: string;
  accent: string;
}> = [
  {
    value: "light",
    label: "Claro mineral",
    description: "Fundo claro com acento azul",
    background: "bg-[#F4F5F7]",
    accent: "bg-[#0052CC]",
  },
  {
    value: "dark",
    label: "Escuro AMOLED",
    description: "Fundo preto com acento ciano",
    background: "bg-[#000000]",
    accent: "bg-[#38BDF8]",
  },
];

function GeneralTab({
  envTokenConfigured,
  databaseConfigured,
}: {
  envTokenConfigured: boolean;
  databaseConfigured: boolean;
}) {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);

  const serverRows: ReadonlyArray<{
    key: string;
    icon: LucideIcon;
    label: string;
    positive: boolean;
    text: string;
  }> = [
    {
      key: "env-token",
      icon: KeyRound,
      label: "Token de ambiente (PULSE_MCP_TOKEN)",
      positive: envTokenConfigured,
      text: envTokenConfigured ? "Configurado" : "Não configurado",
    },
    {
      key: "database",
      icon: SlidersHorizontal,
      label: "Banco de dados",
      positive: databaseConfigured,
      text: databaseConfigured ? "Conectado" : "Não configurado",
    },
  ];

  return (
    <div className="space-y-6">
      <SettingsCard title="Tema" description="Escolha o modo de exibição deste navegador.">
        <div role="radiogroup" aria-label="Tema" className="grid gap-3 sm:grid-cols-2">
          {THEME_OPTIONS.map((option) => {
            const selected = theme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => applyTheme(option.value)}
                className={`relative flex cursor-pointer flex-col gap-3 rounded-xl border p-4 text-left transition-colors duration-150 ${FOCUS_RING} ${
                  selected
                    ? "border-[var(--acento)] bg-[var(--surface-2)]"
                    : "border-[var(--border)] hover:bg-[var(--surface-2)]/60"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span aria-hidden className={`h-4 w-4 rounded-full border border-[var(--border)] ${option.background}`} />
                  <span aria-hidden className={`h-4 w-4 rounded-full border border-[var(--border)] ${option.accent}`} />
                </span>
                <span className="space-y-0.5 pr-6">
                  <span className="block text-sm font-medium text-[var(--text)]">{option.label}</span>
                  <span className="block text-xs text-[var(--text-muted)]">{option.description}</span>
                </span>
                {selected && (
                  <Check
                    aria-hidden
                    className="absolute right-4 top-4 h-4 w-4 text-[var(--acento)]"
                    strokeWidth={1.5}
                  />
                )}
              </button>
            );
          })}
        </div>
      </SettingsCard>

      <SettingsCard title="Estado do servidor" description="Resumo da configuração. Valores secretos não são exibidos.">
        <dl className="divide-y divide-[var(--border)]">
          {serverRows.map((row) => {
            const Icon = row.icon;
            return (
              <div key={row.key} className="flex items-center justify-between gap-3 py-3">
                <dt className="flex min-w-0 items-center gap-2 text-sm text-[var(--text-muted)]">
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden />
                  <span className="truncate">{row.label}</span>
                </dt>
                <dd>
                  <StatusBadge positive={row.positive} label={row.text} />
                </dd>
              </div>
            );
          })}
        </dl>
      </SettingsCard>
    </div>
  );
}
