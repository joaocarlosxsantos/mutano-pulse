"use client";

import {
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, Settings2, Trash2 } from "lucide-react";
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

const TABS: ReadonlyArray<{ key: SettingsTab; label: string }> = [
  { key: "mcp", label: "MCP" },
  { key: "senha", label: "Senha" },
  { key: "geral", label: "Geral" },
];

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

      <div
        role="tablist"
        aria-label="Seções de configurações"
        className="flex gap-1 border-b border-[var(--border)]"
      >
        {TABS.map((item) => {
          const selected = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              id={`tab-${item.key}`}
              aria-selected={selected}
              aria-controls={`panel-${item.key}`}
              onClick={() => selectTab(item.key)}
              className={`-mb-px min-h-11 border-b-2 px-4 text-sm font-medium transition-colors duration-150 md:min-h-9 outline-2 outline-offset-2 outline-[var(--acento)] focus-visible:outline ${
                selected
                  ? "border-[var(--acento)] text-[var(--text)]"
                  : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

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
            <ChangePasswordForm />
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
  );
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
  return (
    <div className="space-y-6">
      <CreateTokenCard />

      <SettingsCard title="Tokens ativos" description="Cada token dá acesso de leitura ao MCP do Pulse.">
        {tokensUnavailable ? (
          <p className="text-sm text-[var(--text-muted)]">
            Não foi possível carregar os tokens agora. Tente novamente em instantes.
          </p>
        ) : tokens.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">Nenhum token criado ainda.</p>
        ) : (
          <TokenList tokens={tokens} />
        )}
      </SettingsCard>

      <SettingsCard title="Como conectar" description="Use o endereço e um token criado acima.">
        <div className="space-y-3 text-sm">
          <div>
            <p className="text-[var(--text-muted)]">Endpoint</p>
            <code className="mt-1 block break-all rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 font-mono text-xs">
              {mcpUrl}
            </code>
          </div>
          <div>
            <p className="text-[var(--text-muted)]">Cabeçalho</p>
            <code className="mt-1 block break-all rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 font-mono text-xs">
              {"Authorization: Bearer <SEU_TOKEN>"}
            </code>
          </div>
          <p className="text-[var(--text-muted)]">
            Substitua <span className="font-mono">&lt;SEU_TOKEN&gt;</span> pelo token gerado. Ele não é exibido de novo depois que você fecha o aviso.
          </p>
        </div>
      </SettingsCard>
    </div>
  );
}

function CreateTokenCard() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ token: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setError(null);
    setCopied(false);
    startTransition(async () => {
      const result: McpTokenActionResult = await createMcpTokenAction(formData);
      if (result.ok && "token" in result) {
        setCreated({ token: result.token, name: result.name });
        form.reset();
        router.refresh();
      } else if (!result.ok) {
        setError(result.error);
      }
    });
  }

  async function copyToken(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      setCopied(false);
      setError("Não foi possível copiar. Selecione o token e copie manualmente.");
    }
  }

  return (
    <Card>
      <CardHeader title="Gerar token" description="O token completo aparece uma única vez." />
      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Field label="Nome do token" htmlFor="mcp-token-name" hint="Opcional. Ex.: Claude no notebook.">
            <Input id="mcp-token-name" name="name" maxLength={80} placeholder="Token MCP" autoComplete="off" />
          </Field>
        </div>
        <SubmitButton pendingLabel="Gerando…" className="min-h-11 md:min-h-9">
          Gerar token
        </SubmitButton>
      </form>

      {error && (
        <p role="alert" className="mt-3 text-sm text-[var(--danger,#b42318)]">
          {error}
        </p>
      )}

      {isPending && <span className="sr-only" aria-live="polite">Gerando token…</span>}

      {created && (
        <div
          role="status"
          className="mt-4 space-y-3 rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-4"
        >
          <p className="text-sm font-medium">Token “{created.name}” criado. Copie agora.</p>
          <code className="block break-all font-mono text-xs">{created.token}</code>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              className="min-h-11 md:min-h-9"
              onClick={() => copyToken(created.token)}
            >
              {copied ? <Check className="h-4 w-4" strokeWidth={1.5} /> : <Copy className="h-4 w-4" strokeWidth={1.5} />}
              {copied ? "Copiado" : "Copiar"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="md"
              className="min-h-11 md:min-h-9"
              onClick={() => {
                setCreated(null);
                setCopied(false);
              }}
            >
              Já copiei, ocultar
            </Button>
          </div>
        </div>
      )}
    </Card>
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
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <p className="truncate text-sm font-medium">{token.name}</p>
        <p className="font-mono text-xs text-[var(--text-muted)]">
          {token.tokenPrefix}… · criado em {formatDate(token.createdAt)} · último uso: {formatDate(token.lastUsedAt)}
        </p>
        {error && <p role="alert" className="text-xs text-[var(--danger,#b42318)]">{error}</p>}
      </div>
      <div className="flex items-center gap-3">
        <span className="text-xs text-[var(--text-muted)]">
          {revoked ? `Revogado em ${formatDate(token.revokedAt)}` : "Ativo"}
        </span>
        {!revoked && (
          <Button
            type="button"
            variant="danger"
            size="sm"
            className="min-h-11 md:min-h-9"
            disabled={isPending}
            onClick={handleRevoke}
          >
            <Trash2 className="h-4 w-4" strokeWidth={1.5} />
            {isPending ? "Revogando…" : "Revogar"}
          </Button>
        )}
      </div>
    </li>
  );
}

function GeneralTab({
  envTokenConfigured,
  databaseConfigured,
}: {
  envTokenConfigured: boolean;
  databaseConfigured: boolean;
}) {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);

  function choose(next: PulseTheme) {
    applyTheme(next);
  }

  return (
    <div className="space-y-6">
      <SettingsCard title="Tema" description="Escolha o modo de exibição deste navegador.">
        <div role="radiogroup" aria-label="Tema" className="flex gap-2">
          {(["light", "dark"] as const).map((option) => {
            const selected = theme === option;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => choose(option)}
                className={`min-h-11 rounded-md border px-4 text-sm transition-colors duration-150 md:min-h-9 outline-2 outline-offset-2 outline-[var(--acento)] focus-visible:outline ${
                  selected
                    ? "border-[var(--acento)] bg-[var(--surface-2)] font-medium"
                    : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {option === "light" ? "Claro" : "Escuro"}
              </button>
            );
          })}
        </div>
      </SettingsCard>

      <SettingsCard title="Estado do servidor" description="Resumo da configuração. Valores secretos não são exibidos.">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.5} />
            <dt className="text-[var(--text-muted)]">Token de ambiente (PULSE_MCP_TOKEN)</dt>
            <dd className="font-medium">{envTokenConfigured ? "Configurado" : "Não configurado"}</dd>
          </div>
          <div className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.5} />
            <dt className="text-[var(--text-muted)]">Banco de dados</dt>
            <dd className="font-medium">{databaseConfigured ? "Conectado" : "Não configurado"}</dd>
          </div>
        </dl>
      </SettingsCard>
    </div>
  );
}
