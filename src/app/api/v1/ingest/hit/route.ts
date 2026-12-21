import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, hasDatabaseUrl } from "@/db";
import { siteAccessDaily, sites } from "@/db/schema";
import { normalizeSiteRoute } from "@/lib/access-route";
import { extractClientIp, hashIpShort } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 512;
const HIT_RATE_LIMIT_MAX = 120;
const HIT_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_ENTRIES = 5_000;

const hitPayloadSchema = z
  .object({
    siteKey: z.string().min(8).max(64),
    path: z.string().min(1).max(256),
  })
  .strict();

interface HitRateEntry {
  count: number;
  resetAtMs: number;
}

const hitRateStore = new Map<string, HitRateEntry>();

export function _resetHitRateLimitForTests(): void {
  hitRateStore.clear();
}

function consumeInMemoryHitRateLimit(
  key: string,
  nowMs: number = Date.now(),
): boolean {
  if (hitRateStore.size > MAX_RATE_LIMIT_ENTRIES) {
    for (const [k, entry] of hitRateStore.entries()) {
      if (entry.resetAtMs <= nowMs) {
        hitRateStore.delete(k);
      }
    }
    while (hitRateStore.size > MAX_RATE_LIMIT_ENTRIES) {
      const oldestKey = hitRateStore.keys().next().value;
      if (oldestKey === undefined) break;
      hitRateStore.delete(oldestKey);
    }
  }

  const existing = hitRateStore.get(key);
  if (!existing || existing.resetAtMs <= nowMs) {
    hitRateStore.set(key, {
      count: 1,
      resetAtMs: nowMs + HIT_RATE_LIMIT_WINDOW_MS,
    });
    return true;
  }

  if (existing.count >= HIT_RATE_LIMIT_MAX) {
    return false;
  }

  existing.count += 1;
  return true;
}

function normalizeOrigin(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }
    return `${url.protocol}//${url.host}`.toLowerCase();
  } catch {
    return null;
  }
}

function isOriginAllowed(
  requestOrigin: string | null,
  requestReferer: string | null,
  allowedOrigins: string[],
): { allowed: boolean; corsOrigin: string | null } {
  const normalizedAllowed = new Set(
    allowedOrigins
      .map((item) => normalizeOrigin(item))
      .filter((item): item is string => item !== null),
  );

  if (requestOrigin) {
    const normalized = normalizeOrigin(requestOrigin);
    if (!normalized || !normalizedAllowed.has(normalized)) {
      return { allowed: false, corsOrigin: null };
    }
    return { allowed: true, corsOrigin: normalized };
  }

  if (requestReferer) {
    const normalized = normalizeOrigin(requestReferer);
    if (!normalized || !normalizedAllowed.has(normalized)) {
      return { allowed: false, corsOrigin: null };
    }
    return { allowed: true, corsOrigin: null };
  }

  // Server-to-server proxy (no Origin or Referer)
  return { allowed: true, corsOrigin: null };
}

function noContent(corsOrigin?: string | null, isPreflight = false): NextResponse {
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
  };

  if (corsOrigin) {
    headers["Access-Control-Allow-Origin"] = corsOrigin;
    headers["Vary"] = "Origin";
    if (isPreflight) {
      headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
      headers["Access-Control-Allow-Headers"] = "Content-Type";
      headers["Access-Control-Max-Age"] = "86400";
    }
  }

  return new NextResponse(null, { status: 204, headers });
}

export async function OPTIONS(request: Request): Promise<NextResponse> {
  const originHeader = request.headers.get("origin");
  const normalizedOrigin = originHeader ? normalizeOrigin(originHeader) : null;

  if (!normalizedOrigin || !hasDatabaseUrl()) {
    return noContent();
  }

  try {
    const db = getDb();
    const activeSites = await db
      .select({ allowedOrigins: sites.allowedOrigins })
      .from(sites)
      .where(eq(sites.active, true));

    const allowed = activeSites.some((site) =>
      (site.allowedOrigins ?? []).some(
        (origin) => normalizeOrigin(origin) === normalizedOrigin,
      ),
    );

    return noContent(allowed ? normalizedOrigin : null, true);
  } catch {
    return noContent();
  }
}

async function readBoundedRequestText(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  if (!request.body) {
    const text = await request.text();
    return Buffer.byteLength(text, "utf8") <= maxBytes ? text : null;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8").decode(merged);
}

export async function POST(request: Request): Promise<NextResponse> {
  const contentType = request.headers.get("content-type") ?? "";
  const mediaType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mediaType !== "application/json" && mediaType !== "text/plain") {
    return noContent();
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      await request.body?.cancel().catch(() => {});
      return noContent();
    }
  }

  let rawBody: string | null;
  try {
    rawBody = await readBoundedRequestText(request, MAX_BODY_BYTES);
  } catch {
    return noContent();
  }

  if (!rawBody) {
    return noContent();
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return noContent();
  }

  const parsed = hitPayloadSchema.safeParse(json);
  if (!parsed.success) {
    return noContent();
  }

  if (!hasDatabaseUrl()) {
    return noContent();
  }

  try {
    const db = getDb();
    const rows = await db
      .select({
        id: sites.id,
        allowedOrigins: sites.allowedOrigins,
        routeMode: sites.routeMode,
        routeAllowlist: sites.routeAllowlist,
      })
      .from(sites)
      .where(
        and(
          eq(sites.publicIngestKey, parsed.data.siteKey),
          eq(sites.active, true),
        ),
      )
      .limit(1);

    const site = rows[0];
    if (!site) {
      return noContent();
    }

    const originCheck = isOriginAllowed(
      request.headers.get("origin"),
      request.headers.get("referer"),
      site.allowedOrigins ?? [],
    );

    if (!originCheck.allowed) {
      return noContent();
    }

    const normalizedRoute = normalizeSiteRoute(parsed.data.path, {
      mode: site.routeMode === "allowlist" ? "allowlist" : "auto",
      allowlist: site.routeAllowlist ?? [],
    });

    if (!normalizedRoute) {
      return noContent(originCheck.corsOrigin);
    }

    const clientIp = extractClientIp(request.headers);
    const rateKey = `pulse:hit:${site.id}:${hashIpShort(clientIp)}`;
    if (!consumeInMemoryHitRateLimit(rateKey)) {
      return noContent(originCheck.corsOrigin);
    }

    const utcDay = new Date().toISOString().slice(0, 10);
    await db
      .insert(siteAccessDaily)
      .values({
        siteId: site.id,
        day: utcDay,
        route: normalizedRoute,
        views: 1,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          siteAccessDaily.siteId,
          siteAccessDaily.day,
          siteAccessDaily.route,
        ],
        set: {
          views: sql`${siteAccessDaily.views} + 1`,
          updatedAt: sql`now()`,
        },
      });

    return noContent(originCheck.corsOrigin);
  } catch (err) {
    console.error(
      "[ingest-hit] failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return noContent();
  }
}
