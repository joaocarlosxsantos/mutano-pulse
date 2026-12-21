import crypto from "node:crypto";
import { getDb, hasDatabaseUrl } from "@/db";
import { siteHealthChecks } from "@/db/schema";
import {
  DEFAULT_FETCH_TIMEOUT_MS,
  SafeFetchError,
  type SafeFetchOptions,
  safeFetch,
} from "@/lib/ssrf";

export interface HealthCheckSiteInput {
  id: string;
  healthUrl: string | null;
  healthExpectedStatus: number;
}

export interface HealthCheckResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  errorCode: string | null;
}

export async function runSiteHealthCheck(
  site: HealthCheckSiteInput,
  fetchOptions?: Pick<SafeFetchOptions, "allowHttpLocalhost" | "lookup" | "fetchImpl">,
): Promise<HealthCheckResult> {
  if (!site.healthUrl) {
    return {
      ok: false,
      statusCode: null,
      latencyMs: 0,
      errorCode: "missing_health_url",
    };
  }

  const startedAt = Date.now();
  let ok = false;
  let statusCode: number | null = null;
  let errorCode: string | null = null;

  try {
    const response = await safeFetch(site.healthUrl, {
      method: "GET",
      timeoutMs: DEFAULT_FETCH_TIMEOUT_MS,
      ...fetchOptions,
    });
    await response.body?.cancel().catch(() => {});

    statusCode = response.status;
    ok = response.status === site.healthExpectedStatus;
    if (!ok) {
      errorCode = "bad_status";
    }
  } catch (err) {
    if (err instanceof SafeFetchError) {
      errorCode = err.code;
    } else {
      errorCode = "network_error";
    }
  }

  const latencyMs = Math.max(0, Date.now() - startedAt);

  if (hasDatabaseUrl()) {
    try {
      const db = getDb();
      await db.insert(siteHealthChecks).values({
        id: crypto.randomBytes(16).toString("hex"),
        siteId: site.id,
        checkedAt: new Date(),
        ok,
        statusCode,
        latencyMs,
        errorCode,
      });
    } catch (err) {
      console.error(
        "[health-check] failed to persist check:",
        err instanceof Error ? err.name : "UnknownError",
      );
    }
  }

  return {
    ok,
    statusCode,
    latencyMs,
    errorCode,
  };
}
