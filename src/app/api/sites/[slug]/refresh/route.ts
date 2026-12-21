import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";
import { sites } from "@/db/schema";
import { getAdminSession } from "@/server/admin/auth";
import {
  checkSharedRateLimit,
  recordSharedFailure,
} from "@/server/rate-limit";
import {
  type HealthCheckResult,
  runSiteHealthCheck,
} from "@/server/sites/health-check";
import {
  fetchAndCacheSiteSnapshot,
  type SnapshotFetchResult,
} from "@/server/sites/snapshot";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;
const SLUG_RE = /^[a-z0-9-]+$/;
const REFRESH_RATE_LIMIT_MAX = 10;
const REFRESH_RATE_LIMIT_WINDOW_MS = 60_000;

export async function POST(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<NextResponse> {
  const session = await getAdminSession();
  if (!session || session.mustChangePassword) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const { slug } = await context.params;
  if (!slug || slug.length > 48 || !SLUG_RE.test(slug)) {
    return NextResponse.json(
      { error: "invalid_slug" },
      { status: 400, headers: NO_STORE_HEADERS },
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
    const rows = await db
      .select({
        id: sites.id,
        slug: sites.slug,
        healthUrl: sites.healthUrl,
        healthExpectedStatus: sites.healthExpectedStatus,
        snapshotUrl: sites.snapshotUrl,
        snapshotSecretEnc: sites.snapshotSecretEnc,
      })
      .from(sites)
      .where(and(eq(sites.slug, slug), eq(sites.active, true)))
      .limit(1);

    const site = rows[0];
    if (!site) {
      return NextResponse.json(
        { error: "not_found" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const rateKey = `pulse:refresh:${site.id}`;
    const rateCheck = await checkSharedRateLimit(
      rateKey,
      REFRESH_RATE_LIMIT_MAX,
      REFRESH_RATE_LIMIT_WINDOW_MS,
    );
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "rate_limited" },
        { status: 429, headers: NO_STORE_HEADERS },
      );
    }
    await recordSharedFailure(rateKey, REFRESH_RATE_LIMIT_WINDOW_MS);

    let health: HealthCheckResult | null = null;
    if (site.healthUrl) {
      health = await runSiteHealthCheck(site);
    }

    let snapshot: Omit<SnapshotFetchResult, "snapshot"> | null = null;
    if (site.snapshotUrl) {
      const snapResult = await fetchAndCacheSiteSnapshot(site);
      snapshot = {
        ok: snapResult.ok,
        latencyMs: snapResult.latencyMs,
        errorCode: snapResult.errorCode,
      };
    }

    return NextResponse.json(
      {
        ok: true,
        slug: site.slug,
        health,
        snapshot,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    console.error(
      "[site-refresh] failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return NextResponse.json(
      { error: "refresh_failed" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
