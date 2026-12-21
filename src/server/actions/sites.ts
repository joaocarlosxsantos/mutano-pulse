"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb, hasDatabaseUrl } from "@/db";
import { sites } from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { requireAdminSession } from "@/server/admin/auth";
import { runSiteHealthCheck } from "@/server/sites/health-check";
import {
  generatePublicIngestKey,
  generateSiteId,
  type SiteAdminView,
  toSiteAdminView,
  validateSiteInput,
} from "@/server/sites/service";
import { fetchAndCacheSiteSnapshot } from "@/server/sites/snapshot";

export interface SiteActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  data?: T;
}

export interface SiteConnectionTestSummary {
  health: {
    ok: boolean;
    statusCode: number | null;
    latencyMs: number;
    errorCode: string | null;
  } | null;
  snapshot: {
    ok: boolean;
    latencyMs: number | null;
    errorCode: string | null;
  } | null;
}

function isUniqueConstraintError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  return record.code === "23505" || record.cause?.code === "23505";
}

function logSafeActionError(context: string, err: unknown): void {
  console.error(
    `[sites-action] ${context}:`,
    err instanceof Error ? err.name : "UnknownError",
  );
}

export async function createSiteAction(
  rawInput: unknown,
): Promise<SiteActionResult<SiteAdminView>> {
  await requireAdminSession();

  const validation = await validateSiteInput(rawInput);
  if (!validation.success) {
    return {
      ok: false,
      error: validation.error,
      fieldErrors: validation.fieldErrors,
    };
  }

  if (!hasDatabaseUrl()) {
    return { ok: false, error: "Banco de dados indisponível no momento." };
  }

  const input = validation.data;
  const siteId = generateSiteId();
  const publicIngestKey = generatePublicIngestKey();

  let snapshotSecretEnc: string | null = null;
  if (input.snapshotSecret) {
    try {
      snapshotSecretEnc = encryptSecret(input.snapshotSecret, siteId);
    } catch (err) {
      logSafeActionError("encryptSecret failed on create", err);
      return {
        ok: false,
        error: "Falha ao cifrar o segredo do snapshot. Verifique a chave de criptografia do servidor.",
      };
    }
  }

  try {
    const db = getDb();
    const now = new Date();
    const inserted = await db
      .insert(sites)
      .values({
        id: siteId,
        slug: input.slug,
        name: input.name,
        baseUrl: input.baseUrl,
        colorToken: input.colorToken,
        active: true,
        publicIngestKey,
        allowedOrigins: input.allowedOrigins,
        routeMode: input.routeMode,
        routeAllowlist: input.routeAllowlist,
        healthUrl: input.healthUrl,
        healthExpectedStatus: input.healthExpectedStatus,
        snapshotUrl: input.snapshotUrl,
        snapshotSecretEnc,
        capabilities: input.capabilities,
        sortOrder: input.sortOrder,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!inserted[0]) {
      return { ok: false, error: "Não foi possível cadastrar o site." };
    }

    revalidatePath("/sites");
    revalidatePath("/");
    return { ok: true, data: toSiteAdminView(inserted[0]) };
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        ok: false,
        error: "Já existe um site cadastrado com este slug.",
        fieldErrors: { slug: "Este slug já está em uso." },
      };
    }
    logSafeActionError("createSiteAction failed", err);
    return { ok: false, error: "Não foi possível cadastrar o site no momento." };
  }
}

export async function updateSiteAction(
  siteId: string,
  rawInput: unknown,
): Promise<SiteActionResult<SiteAdminView>> {
  await requireAdminSession();

  if (!siteId || typeof siteId !== "string" || siteId.length > 32) {
    return { ok: false, error: "Identificador de site inválido." };
  }

  const validation = await validateSiteInput(rawInput);
  if (!validation.success) {
    return {
      ok: false,
      error: validation.error,
      fieldErrors: validation.fieldErrors,
    };
  }

  if (!hasDatabaseUrl()) {
    return { ok: false, error: "Banco de dados indisponível no momento." };
  }

  const input = validation.data;

  try {
    const db = getDb();
    const existingRows = await db
      .select({
        id: sites.id,
        snapshotSecretEnc: sites.snapshotSecretEnc,
      })
      .from(sites)
      .where(eq(sites.id, siteId))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      return { ok: false, error: "Site não encontrado." };
    }

    let nextSnapshotSecretEnc: string | null = existing.snapshotSecretEnc;
    if (input.snapshotSecret) {
      try {
        nextSnapshotSecretEnc = encryptSecret(input.snapshotSecret, existing.id);
      } catch (err) {
        logSafeActionError("encryptSecret failed on update", err);
        return {
          ok: false,
          error: "Falha ao cifrar o segredo do snapshot. Verifique a chave de criptografia do servidor.",
        };
      }
    } else if (input.clearSnapshotSecret) {
      nextSnapshotSecretEnc = null;
    }

    const updated = await db
      .update(sites)
      .set({
        slug: input.slug,
        name: input.name,
        baseUrl: input.baseUrl,
        colorToken: input.colorToken,
        allowedOrigins: input.allowedOrigins,
        routeMode: input.routeMode,
        routeAllowlist: input.routeAllowlist,
        healthUrl: input.healthUrl,
        healthExpectedStatus: input.healthExpectedStatus,
        snapshotUrl: input.snapshotUrl,
        snapshotSecretEnc: nextSnapshotSecretEnc,
        capabilities: input.capabilities,
        sortOrder: input.sortOrder,
        updatedAt: new Date(),
      })
      .where(eq(sites.id, siteId))
      .returning();

    if (!updated[0]) {
      return { ok: false, error: "Não foi possível atualizar o site." };
    }

    revalidatePath("/sites");
    revalidatePath("/");
    return { ok: true, data: toSiteAdminView(updated[0]) };
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        ok: false,
        error: "Já existe um site cadastrado com este slug.",
        fieldErrors: { slug: "Este slug já está em uso." },
      };
    }
    logSafeActionError("updateSiteAction failed", err);
    return { ok: false, error: "Não foi possível atualizar o site no momento." };
  }
}

export async function toggleSiteActiveAction(
  siteId: string,
  active: boolean,
): Promise<SiteActionResult<SiteAdminView>> {
  await requireAdminSession();

  if (!siteId || typeof siteId !== "string" || siteId.length > 32) {
    return { ok: false, error: "Identificador de site inválido." };
  }

  if (!hasDatabaseUrl()) {
    return { ok: false, error: "Banco de dados indisponível no momento." };
  }

  try {
    const db = getDb();
    const updated = await db
      .update(sites)
      .set({
        active: Boolean(active),
        updatedAt: new Date(),
      })
      .where(eq(sites.id, siteId))
      .returning();

    if (!updated[0]) {
      return { ok: false, error: "Site não encontrado." };
    }

    revalidatePath("/sites");
    revalidatePath("/");
    return { ok: true, data: toSiteAdminView(updated[0]) };
  } catch (err) {
    logSafeActionError("toggleSiteActiveAction failed", err);
    return { ok: false, error: "Não foi possível alterar o status do site." };
  }
}

export async function rotateSiteIngestKeyAction(
  siteId: string,
): Promise<SiteActionResult<SiteAdminView>> {
  await requireAdminSession();

  if (!siteId || typeof siteId !== "string" || siteId.length > 32) {
    return { ok: false, error: "Identificador de site inválido." };
  }

  if (!hasDatabaseUrl()) {
    return { ok: false, error: "Banco de dados indisponível no momento." };
  }

  const nextKey = generatePublicIngestKey();

  try {
    const db = getDb();
    const updated = await db
      .update(sites)
      .set({
        publicIngestKey: nextKey,
        updatedAt: new Date(),
      })
      .where(eq(sites.id, siteId))
      .returning();

    if (!updated[0]) {
      return { ok: false, error: "Site não encontrado." };
    }

    revalidatePath("/sites");
    revalidatePath("/");
    return { ok: true, data: toSiteAdminView(updated[0]) };
  } catch (err) {
    logSafeActionError("rotateSiteIngestKeyAction failed", err);
    return { ok: false, error: "Não foi possível rotacionar a chave pública." };
  }
}

export async function testSiteConnectionAction(
  siteId: string,
): Promise<SiteActionResult<SiteConnectionTestSummary>> {
  await requireAdminSession();

  if (!siteId || typeof siteId !== "string" || siteId.length > 32) {
    return { ok: false, error: "Identificador de site inválido." };
  }

  if (!hasDatabaseUrl()) {
    return { ok: false, error: "Banco de dados indisponível no momento." };
  }

  try {
    const db = getDb();
    const rows = await db
      .select({
        id: sites.id,
        healthUrl: sites.healthUrl,
        healthExpectedStatus: sites.healthExpectedStatus,
        snapshotUrl: sites.snapshotUrl,
        snapshotSecretEnc: sites.snapshotSecretEnc,
      })
      .from(sites)
      .where(eq(sites.id, siteId))
      .limit(1);

    const site = rows[0];
    if (!site) {
      return { ok: false, error: "Site não encontrado." };
    }

    if (!site.healthUrl && !site.snapshotUrl) {
      return {
        ok: false,
        error: "Configure uma URL de health ou snapshot antes de testar a conexão.",
      };
    }

    const health = site.healthUrl
      ? await runSiteHealthCheck({
          id: site.id,
          healthUrl: site.healthUrl,
          healthExpectedStatus: site.healthExpectedStatus,
        })
      : null;

    let snapshot: SiteConnectionTestSummary["snapshot"] = null;
    if (site.snapshotUrl) {
      const snapResult = await fetchAndCacheSiteSnapshot({
        id: site.id,
        snapshotUrl: site.snapshotUrl,
        snapshotSecretEnc: site.snapshotSecretEnc,
      });
      snapshot = {
        ok: snapResult.ok,
        latencyMs: snapResult.latencyMs,
        errorCode: snapResult.errorCode,
      };
    }

    revalidatePath("/sites");
    revalidatePath("/");

    return {
      ok: true,
      data: {
        health: health
          ? {
              ok: health.ok,
              statusCode: health.statusCode,
              latencyMs: health.latencyMs,
              errorCode: health.errorCode,
            }
          : null,
        snapshot,
      },
    };
  } catch (err) {
    logSafeActionError("testSiteConnectionAction failed", err);
    return { ok: false, error: "Falha ao testar conexão com o site." };
  }
}
