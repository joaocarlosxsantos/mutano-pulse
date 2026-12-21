import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, hasDatabaseUrl } from "@/db";

export const dynamic = "force-dynamic";

const HEALTH_TIMEOUT_MS = 3_000;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function GET() {
  if (!hasDatabaseUrl()) {
    return NextResponse.json(
      { ok: false, status: "unhealthy" },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const db = getDb();
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("HEALTH_TIMEOUT"));
      }, HEALTH_TIMEOUT_MS);
    });

    await Promise.race([
      db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL statement_timeout = 3000`);
        await tx.execute(sql`SELECT 1`);
      }),
      timeoutPromise,
    ]);

    return NextResponse.json(
      { ok: true, status: "healthy" },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    console.error(
      "[health] check failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return NextResponse.json(
      { ok: false, status: "unhealthy" },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
