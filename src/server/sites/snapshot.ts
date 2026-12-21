import { getDb, hasDatabaseUrl } from "@/db";
import { siteSnapshotCache } from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";
import {
  type PulseProductSnapshotV1,
  pulseProductSnapshotV1Schema,
} from "@/lib/pulse-snapshot";
import {
  DEFAULT_FETCH_TIMEOUT_MS,
  DEFAULT_MAX_BODY_BYTES,
  readBoundedText,
  SafeFetchError,
  type SafeFetchOptions,
  safeFetch,
} from "@/lib/ssrf";

export const SNAPSHOT_CACHE_TTL_MS = 5 * 60_000;

export interface SnapshotSiteInput {
  id: string;
  snapshotUrl: string | null;
  snapshotSecretEnc: string | null;
}

export interface SnapshotFetchResult {
  ok: boolean;
  latencyMs: number | null;
  errorCode: string | null;
  snapshot?: PulseProductSnapshotV1;
}

async function persistSnapshotSuccess(
  siteId: string,
  payload: PulseProductSnapshotV1,
  latencyMs: number,
  now: Date,
): Promise<void> {
  if (!hasDatabaseUrl()) return;

  const db = getDb();
  await db
    .insert(siteSnapshotCache)
    .values({
      siteId,
      payload: payload as unknown as Record<string, unknown>,
      fetchedAt: now,
      latencyMs,
      lastError: null,
      lastErrorAt: null,
    })
    .onConflictDoUpdate({
      target: siteSnapshotCache.siteId,
      set: {
        payload: payload as unknown as Record<string, unknown>,
        fetchedAt: now,
        latencyMs,
        lastError: null,
        lastErrorAt: null,
      },
    });
}

async function persistSnapshotError(
  siteId: string,
  errorCode: string,
  now: Date,
): Promise<void> {
  if (!hasDatabaseUrl()) return;

  const sanitizedError = errorCode.slice(0, 64);
  const db = getDb();
  await db
    .insert(siteSnapshotCache)
    .values({
      siteId,
      payload: null,
      fetchedAt: null,
      latencyMs: null,
      lastError: sanitizedError,
      lastErrorAt: now,
    })
    .onConflictDoUpdate({
      target: siteSnapshotCache.siteId,
      set: {
        lastError: sanitizedError,
        lastErrorAt: now,
      },
    });
}

export async function fetchAndCacheSiteSnapshot(
  site: SnapshotSiteInput,
  fetchOptions?: Pick<SafeFetchOptions, "allowHttpLocalhost" | "lookup" | "fetchImpl">,
): Promise<SnapshotFetchResult> {
  if (!site.snapshotUrl) {
    return {
      ok: false,
      latencyMs: null,
      errorCode: "missing_snapshot_url",
    };
  }

  const now = new Date();

  if (!site.snapshotSecretEnc) {
    await persistSnapshotError(site.id, "missing_secret", now);
    return {
      ok: false,
      latencyMs: null,
      errorCode: "missing_secret",
    };
  }

  let bearerToken: string;
  try {
    bearerToken = decryptSecret(site.snapshotSecretEnc, site.id);
  } catch {
    await persistSnapshotError(site.id, "decrypt_failed", now);
    return {
      ok: false,
      latencyMs: null,
      errorCode: "decrypt_failed",
    };
  }

  const startedAt = Date.now();
  try {
    const response = await safeFetch(site.snapshotUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        Accept: "application/json",
      },
      timeoutMs: DEFAULT_FETCH_TIMEOUT_MS,
      ...fetchOptions,
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      await persistSnapshotError(site.id, "bad_status", now);
      return {
        ok: false,
        latencyMs: Math.max(0, Date.now() - startedAt),
        errorCode: "bad_status",
      };
    }

    const rawText = await readBoundedText(response, DEFAULT_MAX_BODY_BYTES);
    const latencyMs = Math.max(0, Date.now() - startedAt);

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      await persistSnapshotError(site.id, "invalid_json", now);
      return {
        ok: false,
        latencyMs,
        errorCode: "invalid_json",
      };
    }

    const validation = pulseProductSnapshotV1Schema.safeParse(parsedJson);
    if (!validation.success) {
      await persistSnapshotError(site.id, "invalid_schema", now);
      return {
        ok: false,
        latencyMs,
        errorCode: "invalid_schema",
      };
    }

    await persistSnapshotSuccess(site.id, validation.data, latencyMs, now);
    return {
      ok: true,
      latencyMs,
      errorCode: null,
      snapshot: validation.data,
    };
  } catch (err) {
    const errorCode =
      err instanceof SafeFetchError ? err.code : "network_error";
    await persistSnapshotError(site.id, errorCode, now);
    return {
      ok: false,
      latencyMs: Math.max(0, Date.now() - startedAt),
      errorCode,
    };
  }
}
