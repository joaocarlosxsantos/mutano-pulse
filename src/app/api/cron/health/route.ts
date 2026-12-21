import crypto from "node:crypto";
import { eq, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { siteHealthChecks, sites, siteSnapshotCache } from "@/db/schema";
import { runSiteHealthCheck } from "@/server/sites/health-check";
import {
  fetchAndCacheSiteSnapshot,
  SNAPSHOT_CACHE_TTL_MS,
} from "@/server/sites/snapshot";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;
const MAX_CONCURRENCY = 5;
const RETENTION_DAYS = 90;
const PLACEHOLDER_SECRET_RE =
  /^(change-me|replace-with|your[-_]|troque-por|exemplo|example|placeholder)/i;

function getCronSecret(): string | null {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (secret.length < 32 || PLACEHOLDER_SECRET_RE.test(secret)) {
    return null;
  }
  return secret;
}

function isAuthorizedCronRequest(request: Request): boolean {
  const expectedSecret = getCronSecret();
  if (!expectedSecret) {
    return false;
  }

  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return false;
  }

  const providedToken = authHeader.slice("Bearer ".length).trim();
  if (!providedToken) {
    return false;
  }

  const providedBuf = Buffer.from(providedToken, "utf8");
  const expectedBuf = Buffer.from(expectedSecret, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current]);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  if (workerCount === 0) return [];

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

async function handleCronHealth(request: Request): Promise<NextResponse> {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  if (!hasDatabaseUrl()) {
    return NextResponse.json(
      { error: "database_unavailable" },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const db = getDb();
    const activeSites = await db
      .select({
        id: sites.id,
        healthUrl: sites.healthUrl,
        healthExpectedStatus: sites.healthExpectedStatus,
        snapshotUrl: sites.snapshotUrl,
        snapshotSecretEnc: sites.snapshotSecretEnc,
      })
      .from(sites)
      .where(eq(sites.active, true));

    const sitesWithHealth = activeSites.filter((s) => Boolean(s.healthUrl));
    const healthResults = await runWithConcurrency(
      sitesWithHealth,
      MAX_CONCURRENCY,
      (site) => runSiteHealthCheck(site),
    );

    const sitesWithSnapshot = activeSites.filter((s) => Boolean(s.snapshotUrl));
    let snapshotsToRefresh = sitesWithSnapshot;

    if (sitesWithSnapshot.length > 0) {
      const cacheRows = await db
        .select({
          siteId: siteSnapshotCache.siteId,
          fetchedAt: siteSnapshotCache.fetchedAt,
        })
        .from(siteSnapshotCache);

      const fetchedAtBySite = new Map<string, Date | null>(
        cacheRows.map((row) => [row.siteId, row.fetchedAt]),
      );

      const nowMs = Date.now();
      snapshotsToRefresh = sitesWithSnapshot.filter((site) => {
        const fetchedAt = fetchedAtBySite.get(site.id);
        if (!fetchedAt) return true;
        return nowMs - fetchedAt.getTime() > SNAPSHOT_CACHE_TTL_MS;
      });
    }

    const snapshotResults = await runWithConcurrency(
      snapshotsToRefresh,
      MAX_CONCURRENCY,
      (site) => fetchAndCacheSiteSnapshot(site),
    );

    const cutoffDate = new Date(
      Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    await db
      .delete(siteHealthChecks)
      .where(lt(siteHealthChecks.checkedAt, cutoffDate));

    return NextResponse.json(
      {
        ok: true,
        healthChecked: healthResults.length,
        healthOk: healthResults.filter((r) => r.ok).length,
        snapshotsRefreshed: snapshotResults.length,
        snapshotsOk: snapshotResults.filter((r) => r.ok).length,
        prunedBefore: cutoffDate.toISOString(),
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    console.error(
      "[cron-health] execution failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return NextResponse.json(
      { error: "cron_failed" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function GET(request: Request): Promise<NextResponse> {
  return handleCronHealth(request);
}

export async function POST(request: Request): Promise<NextResponse> {
  return handleCronHealth(request);
}
