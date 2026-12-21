import crypto from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabaseUrl } from "@/db";
import { sites } from "@/db/schema";
import {
  type AssertSafeUrlOptions,
  assertSafeExternalUrl,
  SafeFetchError,
} from "@/lib/ssrf";

import {
  buildIntegrationSnippets,
  SITE_COLOR_TOKENS,
  type SiteAdminView,
  type SiteColorToken,
  type SiteIntegrationSnippets,
} from "@/lib/site-snippets";

export {
  buildIntegrationSnippets,
  SITE_COLOR_TOKENS,
  type SiteAdminView,
  type SiteColorToken,
  type SiteIntegrationSnippets,
};

const SLUG_RE = /^[a-z0-9-]+$/;

export function generateSiteId(): string {
  return `site_${crypto.randomBytes(12).toString("hex")}`;
}

export function generatePublicIngestKey(): string {
  return `pk_pulse_${crypto.randomBytes(16).toString("hex")}`;
}

export function normalizeOriginEntry(raw: string): string | null {
  const trimmed = raw.trim();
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

export function normalizeAllowlistRoute(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith("/")) {
    return null;
  }
  const hashIndex = trimmed.indexOf("#");
  const withoutHash =
    hashIndex === -1 ? trimmed : trimmed.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  const withoutQuery =
    queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  const collapsed = withoutQuery.replace(/\/{2,}/g, "/");
  const normalized =
    collapsed.length > 1 && collapsed.endsWith("/")
      ? collapsed.slice(0, -1)
      : collapsed;

  if (!normalized.startsWith("/") || normalized.length > 96) {
    return null;
  }
  return normalized;
}

const optionalUrlSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value): string | null => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((value) => value === null || value.length <= 500, {
    message: "URL deve ter no máximo 500 caracteres.",
  });

const optionalSecretSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value): string | undefined => {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  })
  .refine(
    (value) =>
      value === undefined || (value.length >= 16 && value.length <= 256),
    {
      message: "O segredo do snapshot deve ter entre 16 e 256 caracteres.",
    },
  );

export const siteInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Informe o nome do site.")
    .max(80, "Nome deve ter no máximo 80 caracteres."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "Slug deve ter no mínimo 2 caracteres.")
    .max(48, "Slug deve ter no máximo 48 caracteres.")
    .regex(SLUG_RE, "Slug deve conter apenas letras minúsculas, números e hífens."),
  baseUrl: z
    .string()
    .trim()
    .min(1, "Informe a URL base do site.")
    .max(500, "URL base deve ter no máximo 500 caracteres."),
  colorToken: z.enum(SITE_COLOR_TOKENS).default("accent"),
  capabilities: z.object({
    access: z.boolean(),
    health: z.boolean(),
    users: z.boolean(),
    productMetrics: z.boolean(),
  }),
  allowedOrigins: z
    .array(z.string())
    .default([])
    .transform((items, ctx) => {
      const unique = new Set<string>();
      for (const item of items) {
        const trimmed = item.trim();
        if (!trimmed) continue;
        const normalized = normalizeOriginEntry(trimmed);
        if (!normalized) {
          ctx.addIssue({
            code: "custom",
            message: `Origem inválida: "${trimmed}". Use protocolo e host (ex.: https://exemplo.com).`,
          });
          return z.NEVER;
        }
        unique.add(normalized);
      }
      return Array.from(unique);
    }),
  routeMode: z.enum(["auto", "allowlist"]).default("auto"),
  routeAllowlist: z
    .array(z.string())
    .default([])
    .transform((items, ctx) => {
      const unique = new Set<string>();
      for (const item of items) {
        const trimmed = item.trim();
        if (!trimmed) continue;
        const normalized = normalizeAllowlistRoute(trimmed);
        if (!normalized) {
          ctx.addIssue({
            code: "custom",
            message: `Rota inválida na allowlist: "${trimmed}". Deve começar com "/" e ter até 96 caracteres.`,
          });
          return z.NEVER;
        }
        unique.add(normalized);
      }
      return Array.from(unique);
    }),
  healthUrl: optionalUrlSchema,
  healthExpectedStatus: z.coerce
    .number()
    .int("Status esperado deve ser inteiro.")
    .min(100, "Status esperado deve ser entre 100 e 599.")
    .max(599, "Status esperado deve ser entre 100 e 599.")
    .default(200),
  snapshotUrl: optionalUrlSchema,
  snapshotSecret: optionalSecretSchema,
  clearSnapshotSecret: z.boolean().optional().default(false),
  sortOrder: z.coerce
    .number()
    .int("Ordem deve ser um número inteiro.")
    .min(0, "Ordem deve ser maior ou igual a 0.")
    .default(0),
});

export type SiteInput = z.infer<typeof siteInputSchema>;

export interface SiteValidationResult {
  success: true;
  data: SiteInput;
}

export interface SiteValidationError {
  success: false;
  error: string;
  fieldErrors: Record<string, string>;
}

function formatSafeUrlError(err: unknown, label: string): string {
  if (err instanceof SafeFetchError) {
    if (err.code === "dns_blocked") {
      return `${label} resolve para endereço interno ou não permitido (bloqueio anti-SSRF).`;
    }
    return `${label} inválida ou bloqueada pela política anti-SSRF (exija HTTPS público).`;
  }
  return `${label} inválida.`;
}

export function applySiteOriginDefaults(data: SiteInput): SiteInput {
  const origin = normalizeOriginEntry(data.baseUrl);
  if (!origin) {
    return data;
  }

  return {
    ...data,
    allowedOrigins:
      data.allowedOrigins.length === 0 && data.capabilities.access
        ? [origin]
        : data.allowedOrigins,
    healthUrl:
      !data.healthUrl && data.capabilities.health
        ? `${origin}/api/health`
        : data.healthUrl,
    snapshotUrl:
      !data.snapshotUrl &&
      (data.capabilities.users || data.capabilities.productMetrics)
        ? `${origin}/api/pulse/snapshot`
        : data.snapshotUrl,
  };
}

export async function validateSiteInput(
  rawInput: unknown,
  urlOptions?: AssertSafeUrlOptions,
): Promise<SiteValidationResult | SiteValidationError> {
  const parsed = siteInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Dados do site inválidos.",
      fieldErrors,
    };
  }

  let data = parsed.data;
  const fieldErrors: Record<string, string> = {};

  try {
    await assertSafeExternalUrl(data.baseUrl, urlOptions);
  } catch (err) {
    fieldErrors.baseUrl = formatSafeUrlError(err, "URL base");
  }

  if (!fieldErrors.baseUrl) {
    data = applySiteOriginDefaults(data);
  }

  if (data.healthUrl) {
    try {
      await assertSafeExternalUrl(data.healthUrl, urlOptions);
    } catch (err) {
      fieldErrors.healthUrl = formatSafeUrlError(err, "URL de health");
    }
  }

  if (data.snapshotUrl) {
    try {
      await assertSafeExternalUrl(data.snapshotUrl, urlOptions);
    } catch (err) {
      fieldErrors.snapshotUrl = formatSafeUrlError(err, "URL de snapshot");
    }
  }

  const firstError = Object.values(fieldErrors)[0];
  if (firstError) {
    return {
      success: false,
      error: firstError,
      fieldErrors,
    };
  }

  return { success: true, data };
}

type SiteRow = typeof sites.$inferSelect;

export function toSiteAdminView(row: SiteRow): SiteAdminView {
  const colorToken = (SITE_COLOR_TOKENS as readonly string[]).includes(
    row.colorToken,
  )
    ? (row.colorToken as SiteColorToken)
    : "accent";

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    baseUrl: row.baseUrl,
    colorToken,
    active: row.active,
    publicIngestKey: row.publicIngestKey,
    allowedOrigins: Array.isArray(row.allowedOrigins) ? row.allowedOrigins : [],
    routeMode: row.routeMode === "allowlist" ? "allowlist" : "auto",
    routeAllowlist: Array.isArray(row.routeAllowlist) ? row.routeAllowlist : [],
    healthUrl: row.healthUrl ?? null,
    healthExpectedStatus: row.healthExpectedStatus,
    snapshotUrl: row.snapshotUrl ?? null,
    hasSnapshotSecret: Boolean(row.snapshotSecretEnc),
    capabilities: row.capabilities,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listSitesForAdmin(): Promise<SiteAdminView[]> {
  if (!hasDatabaseUrl()) {
    return [];
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(sites)
    .orderBy(asc(sites.sortOrder), asc(sites.createdAt));

  return rows.map(toSiteAdminView);
}

export async function getSiteBySlugForAdmin(
  slug: string,
): Promise<SiteAdminView | null> {
  if (!hasDatabaseUrl()) {
    return null;
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(sites)
    .where(eq(sites.slug, slug))
    .limit(1);

  return rows[0] ? toSiteAdminView(rows[0]) : null;
}
