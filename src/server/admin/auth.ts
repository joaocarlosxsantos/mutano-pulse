import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { adminUsers } from "@/db/schema";

export const PULSE_SESSION_COOKIE = "pulse_session";
export const SESSION_MAX_AGE_SECONDS = 28_800; // 8 hours

const TOKEN_PREFIX = "pulse_v1";
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const PLACEHOLDER_SECRET_RE =
  /^(change-me|replace-with|your[-_]|troque-por|exemplo|example|placeholder)/i;

export interface AdminSessionPayload {
  aid: string;
  ver: number;
  iat: number;
  exp: number;
}

export interface AdminSession {
  adminId: string;
  username: string;
  mustChangePassword: boolean;
  sessionVersion: number;
}

export function getPulseAuthSecret(): string {
  const secret = process.env.PULSE_AUTH_SECRET?.trim() ?? "";
  if (secret.length < 32 || PLACEHOLDER_SECRET_RE.test(secret)) {
    throw new Error(
      "PULSE_AUTH_SECRET must be at least 32 characters and not a placeholder.",
    );
  }
  return secret;
}

function signPayload(payloadB64Url: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${TOKEN_PREFIX}.${payloadB64Url}`)
    .digest("base64url");
}

export function createAdminSessionToken(
  input: { aid: string; ver: number },
  nowMs: number = Date.now(),
): string {
  const secret = getPulseAuthSecret();
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + SESSION_MAX_AGE_SECONDS;

  const payload: AdminSessionPayload = {
    aid: input.aid,
    ver: input.ver,
    iat,
    exp,
  };

  const payloadB64Url = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sigB64Url = signPayload(payloadB64Url, secret);

  return `${TOKEN_PREFIX}.${payloadB64Url}.${sigB64Url}`;
}

export function verifyAdminSessionToken(
  token: string,
  nowMs: number = Date.now(),
): AdminSessionPayload | null {
  if (!token || typeof token !== "string") {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [prefix, payloadB64Url, sigB64Url] = parts;
  if (
    prefix !== TOKEN_PREFIX ||
    !BASE64URL_RE.test(payloadB64Url) ||
    !BASE64URL_RE.test(sigB64Url)
  ) {
    return null;
  }

  let secret: string;
  try {
    secret = getPulseAuthSecret();
  } catch {
    return null;
  }

  const expectedSig = signPayload(payloadB64Url, secret);
  const actualBuf = Buffer.from(sigB64Url, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (actualBuf.length !== expectedBuf.length) {
    return null;
  }

  if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  try {
    const raw = Buffer.from(payloadB64Url, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as Partial<AdminSessionPayload>;
    if (
      typeof parsed.aid !== "string" ||
      parsed.aid.length === 0 ||
      typeof parsed.ver !== "number" ||
      !Number.isInteger(parsed.ver) ||
      typeof parsed.iat !== "number" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }

    const nowSec = Math.floor(nowMs / 1000);
    if (parsed.exp <= nowSec) {
      return null;
    }

    return {
      aid: parsed.aid,
      ver: parsed.ver,
      iat: parsed.iat,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function getSessionCookieOptions(maxAge: number = SESSION_MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(PULSE_SESSION_COOKIE)?.value;
  if (!token) {
    return null;
  }

  const payload = verifyAdminSessionToken(token);
  if (!payload) {
    return null;
  }

  try {
    const db = getDb();
    const rows = await db
      .select({
        id: adminUsers.id,
        username: adminUsers.username,
        mustChangePassword: adminUsers.mustChangePassword,
        sessionVersion: adminUsers.sessionVersion,
        active: adminUsers.active,
      })
      .from(adminUsers)
      .where(eq(adminUsers.id, payload.aid))
      .limit(1);

    const admin = rows[0];
    if (!admin || !admin.active || admin.sessionVersion !== payload.ver) {
      return null;
    }

    return {
      adminId: admin.id,
      username: admin.username,
      mustChangePassword: admin.mustChangePassword,
      sessionVersion: admin.sessionVersion,
    };
  } catch (err) {
    console.error(
      "[admin-auth] session lookup failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return null;
  }
}

export async function requireAdminSession(options?: {
  allowPasswordChangeOnly?: boolean;
}): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) {
    redirect("/login");
  }

  if (session.mustChangePassword && !options?.allowPasswordChangeOnly) {
    redirect("/trocar-senha");
  }

  return session;
}
