import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCookiesGet, mockRedirect, mockSelectResult } = vi.hoisted(() => ({
  mockCookiesGet: vi.fn(),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  mockSelectResult: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookiesGet,
  })),
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
}));

vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          limit: mockSelectResult,
        }),
      }),
    }),
  }),
}));

import {
  createAdminSessionToken,
  getAdminSession,
  getPulseAuthSecret,
  PULSE_SESSION_COOKIE,
  requireAdminSession,
  SESSION_MAX_AGE_SECONDS,
  verifyAdminSessionToken,
} from "./auth";

const VALID_SECRET = "a".repeat(32);

describe("admin auth", () => {
  const originalEnv = process.env.PULSE_AUTH_SECRET;

  beforeEach(() => {
    process.env.PULSE_AUTH_SECRET = VALID_SECRET;
    mockCookiesGet.mockReset();
    mockRedirect.mockClear();
    mockSelectResult.mockReset();
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.PULSE_AUTH_SECRET;
    } else {
      process.env.PULSE_AUTH_SECRET = originalEnv;
    }
  });

  it("rejects missing, short, or placeholder PULSE_AUTH_SECRET", () => {
    delete process.env.PULSE_AUTH_SECRET;
    expect(() => getPulseAuthSecret()).toThrow();

    process.env.PULSE_AUTH_SECRET = "short-secret";
    expect(() => getPulseAuthSecret()).toThrow();

    process.env.PULSE_AUTH_SECRET = "change-me-please-with-32-characters-long";
    expect(() => getPulseAuthSecret()).toThrow();

    process.env.PULSE_AUTH_SECRET = "troque-por-um-segredo-bem-grande-aqui";
    expect(() => getPulseAuthSecret()).toThrow();

    process.env.PULSE_AUTH_SECRET = VALID_SECRET;
    expect(getPulseAuthSecret()).toBe(VALID_SECRET);
  });

  it("creates and verifies a valid HMAC-SHA256 session token", () => {
    const nowMs = 1_700_000_000_000;
    const token = createAdminSessionToken({ aid: "adm_1", ver: 2 }, nowMs);

    expect(token.startsWith("pulse_v1.")).toBe(true);
    const payload = verifyAdminSessionToken(token, nowMs + 1_000);
    expect(payload).toEqual({
      aid: "adm_1",
      ver: 2,
      iat: 1_700_000_000,
      exp: 1_700_000_000 + SESSION_MAX_AGE_SECONDS,
    });
  });

  it("rejects expired tokens", () => {
    const nowMs = 1_700_000_000_000;
    const token = createAdminSessionToken({ aid: "adm_1", ver: 1 }, nowMs);

    const expiredAtMs = nowMs + SESSION_MAX_AGE_SECONDS * 1000;
    expect(verifyAdminSessionToken(token, expiredAtMs)).toBeNull();
  });

  it("rejects tampered tokens and malformed signatures", () => {
    const nowMs = 1_700_000_000_000;
    const token = createAdminSessionToken({ aid: "adm_1", ver: 1 }, nowMs);
    const [prefix, payloadB64, sigB64] = token.split(".");

    const tamperedPayload = Buffer.from(
      JSON.stringify({
        aid: "adm_other",
        ver: 1,
        iat: 1_700_000_000,
        exp: 1_700_000_000 + SESSION_MAX_AGE_SECONDS,
      }),
      "utf8",
    ).toString("base64url");

    expect(
      verifyAdminSessionToken(`${prefix}.${tamperedPayload}.${sigB64}`, nowMs),
    ).toBeNull();
    expect(
      verifyAdminSessionToken(`${prefix}.${payloadB64}.invalid-sig`, nowMs),
    ).toBeNull();
    expect(
      verifyAdminSessionToken(`${prefix}.${payloadB64}.${sigB64}extra`, nowMs),
    ).toBeNull();
    expect(verifyAdminSessionToken("bad_prefix.abc.def", nowMs)).toBeNull();
  });

  it("validates active and sessionVersion in getAdminSession", async () => {
    const token = createAdminSessionToken({ aid: "adm_1", ver: 3 });
    mockCookiesGet.mockImplementation((name: string) =>
      name === PULSE_SESSION_COOKIE ? { value: token } : undefined,
    );

    mockSelectResult.mockResolvedValueOnce([
      {
        id: "adm_1",
        username: "admin",
        mustChangePassword: false,
        sessionVersion: 3,
        active: true,
      },
    ]);
    const validSession = await getAdminSession();
    expect(validSession).toEqual({
      adminId: "adm_1",
      username: "admin",
      mustChangePassword: false,
      sessionVersion: 3,
    });

    mockSelectResult.mockResolvedValueOnce([
      {
        id: "adm_1",
        username: "admin",
        mustChangePassword: false,
        sessionVersion: 4,
        active: true,
      },
    ]);
    expect(await getAdminSession()).toBeNull();

    mockSelectResult.mockResolvedValueOnce([
      {
        id: "adm_1",
        username: "admin",
        mustChangePassword: false,
        sessionVersion: 3,
        active: false,
      },
    ]);
    expect(await getAdminSession()).toBeNull();
  });

  it("redirects in requireAdminSession when unauthenticated or mustChangePassword", async () => {
    mockCookiesGet.mockReturnValue(undefined);
    await expect(requireAdminSession()).rejects.toThrow("NEXT_REDIRECT:/login");

    const token = createAdminSessionToken({ aid: "adm_1", ver: 1 });
    mockCookiesGet.mockReturnValue({ value: token });
    mockSelectResult.mockResolvedValue([
      {
        id: "adm_1",
        username: "admin",
        mustChangePassword: true,
        sessionVersion: 1,
        active: true,
      },
    ]);

    await expect(requireAdminSession()).rejects.toThrow(
      "NEXT_REDIRECT:/trocar-senha",
    );

    const allowed = await requireAdminSession({
      allowPasswordChangeOnly: true,
    });
    expect(allowed.mustChangePassword).toBe(true);
  });
});
