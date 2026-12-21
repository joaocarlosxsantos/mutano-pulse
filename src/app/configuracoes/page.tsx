import { headers } from "next/headers";
import { hasDatabaseUrl } from "@/db";
import { PulseHeader } from "@/components/pulse/pulse-header";
import {
  SettingsShell,
  type SettingsTab,
} from "@/components/settings/settings-shell";
import { resolvePulseOrigin } from "@/lib/pulse-origin";
import { requireAdminSession } from "@/server/admin/auth";
import { isUsableMcpToken } from "@/server/mcp/auth";
import { listMcpTokens, type McpTokenRecord } from "@/server/mcp/tokens";

export const dynamic = "force-dynamic";

const TAB_KEYS: ReadonlyArray<SettingsTab> = ["mcp", "senha", "geral"];

function parseTab(value: string | string[] | undefined): SettingsTab {
  const raw = Array.isArray(value) ? value[0] : value;
  return TAB_KEYS.find((key) => key === raw) ?? "mcp";
}

export default async function ConfiguracoesPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string | string[] }>;
}) {
  const session = await requireAdminSession();
  const params = await searchParams;
  const tab = parseTab(params.aba);
  const pulseOrigin = resolvePulseOrigin(await headers());

  let tokens: McpTokenRecord[] = [];
  let tokensUnavailable = false;
  try {
    tokens = await listMcpTokens();
  } catch (err) {
    tokensUnavailable = true;
    console.error(
      "[configuracoes] listMcpTokens failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <PulseHeader username={session.username} showMonitoringBar={false} />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <SettingsShell
          initialTab={tab}
          mcpUrl={`${pulseOrigin}/api/mcp`}
          tokens={tokens}
          tokensUnavailable={tokensUnavailable}
          envTokenConfigured={isUsableMcpToken(process.env.PULSE_MCP_TOKEN ?? "")}
          databaseConfigured={hasDatabaseUrl()}
        />
      </main>
    </div>
  );
}
