import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb, hasDatabaseUrl } from "@/db";
import { rateLimits } from "@/db/schema";

export interface RateLimitCheckResult {
  allowed: boolean;
  count: number;
  resetAt: Date;
}

export interface RateLimitRecordResult {
  count: number;
  resetAt: Date;
}

interface MemoryRateLimitEntry {
  count: number;
  resetAtMs: number;
}

const MAX_MEMORY_ENTRIES = 1_000;
const memoryStore = new Map<string, MemoryRateLimitEntry>();

function pruneMemoryStore(nowMs: number): void {
  if (memoryStore.size <= MAX_MEMORY_ENTRIES) {
    return;
  }
  for (const [key, entry] of memoryStore.entries()) {
    if (entry.resetAtMs <= nowMs) {
      memoryStore.delete(key);
    }
  }
  while (memoryStore.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryStore.keys().next().value;
    if (oldestKey === undefined) break;
    memoryStore.delete(oldestKey);
  }
}

export function _resetMemoryRateLimitForTests(): void {
  memoryStore.clear();
}

export function extractClientIp(headers: {
  get(name: string): string | null;
}): string {
  const vercelForwarded = headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const first = vercelForwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const parts = forwardedFor
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const last = parts[parts.length - 1];
    if (last) return last;
  }

  return "127.0.0.1";
}

export function hashIpShort(ip: string): string {
  return crypto.createHash("sha256").update(ip).digest("hex").slice(0, 16);
}

export async function checkSharedRateLimit(
  key: string,
  maxFailures: number,
  windowMs: number,
  nowMs: number = Date.now(),
): Promise<RateLimitCheckResult> {
  const now = new Date(nowMs);

  if (!hasDatabaseUrl()) {
    const entry = memoryStore.get(key);
    if (!entry || entry.resetAtMs <= nowMs) {
      if (entry) memoryStore.delete(key);
      return {
        allowed: true,
        count: 0,
        resetAt: new Date(nowMs + windowMs),
      };
    }
    return {
      allowed: entry.count < maxFailures,
      count: entry.count,
      resetAt: new Date(entry.resetAtMs),
    };
  }

  try {
    const db = getDb();
    const rows = await db
      .select({
        count: rateLimits.count,
        resetAt: rateLimits.resetAt,
      })
      .from(rateLimits)
      .where(eq(rateLimits.key, key))
      .limit(1);

    const row = rows[0];
    if (!row || row.resetAt.getTime() <= nowMs) {
      return {
        allowed: true,
        count: 0,
        resetAt: new Date(now.getTime() + windowMs),
      };
    }

    return {
      allowed: row.count < maxFailures,
      count: row.count,
      resetAt: row.resetAt,
    };
  } catch (err) {
    console.error(
      "[rate-limit] check failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return {
      allowed: true,
      count: 0,
      resetAt: new Date(nowMs + windowMs),
    };
  }
}

export async function recordSharedFailure(
  key: string,
  windowMs: number,
  nowMs: number = Date.now(),
): Promise<RateLimitRecordResult> {
  const now = new Date(nowMs);
  const newResetAt = new Date(nowMs + windowMs);

  if (!hasDatabaseUrl()) {
    pruneMemoryStore(nowMs);
    const existing = memoryStore.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      const nextEntry = { count: 1, resetAtMs: nowMs + windowMs };
      memoryStore.set(key, nextEntry);
      return { count: 1, resetAt: newResetAt };
    }
    existing.count += 1;
    return { count: existing.count, resetAt: new Date(existing.resetAtMs) };
  }

  try {
    const db = getDb();
    const rows = await db
      .insert(rateLimits)
      .values({
        key,
        count: 1,
        resetAt: newResetAt,
      })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`CASE WHEN ${rateLimits.resetAt} <= ${now.toISOString()}::timestamptz THEN 1 ELSE ${rateLimits.count} + 1 END`,
          resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= ${now.toISOString()}::timestamptz THEN ${newResetAt.toISOString()}::timestamptz ELSE ${rateLimits.resetAt} END`,
        },
      })
      .returning({
        count: rateLimits.count,
        resetAt: rateLimits.resetAt,
      });

    const row = rows[0];
    return row
      ? { count: row.count, resetAt: row.resetAt }
      : { count: 1, resetAt: newResetAt };
  } catch (err) {
    console.error(
      "[rate-limit] record failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return { count: 1, resetAt: newResetAt };
  }
}

export async function clearSharedFailures(key: string): Promise<void> {
  if (!hasDatabaseUrl()) {
    memoryStore.delete(key);
    return;
  }

  try {
    const db = getDb();
    await db.delete(rateLimits).where(eq(rateLimits.key, key));
  } catch (err) {
    console.error(
      "[rate-limit] clear failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
  }
}
