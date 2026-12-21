import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetAdminSession,
  mockHasDatabaseUrl,
  mockSiteSelectLimit,
  mockCheckSharedRateLimit,
  mockRecordSharedFailure,
  mockRunSiteHealthCheck,
  mockFetchAndCacheSiteSnapshot,
} = vi.hoisted(() => ({
  mockGetAdminSession: vi.fn(),
  mockHasDatabaseUrl: vi.fn(),
  mockSiteSelectLimit: vi.fn(),
  mockCheckSharedRateLimit: vi.fn(),
  mockRecordSharedFailure: vi.fn(),
  mockRunSiteHealthCheck: vi.fn(),
  mockFetchAndCacheSiteSnapshot: vi.fn(),
}));

vi.mock("@/server/admin/auth", () => ({
  getAdminSession: mockGetAdminSession,
}));

vi.mock("@/db", () => ({
  hasDatabaseUrl: mockHasDatabaseUrl,
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          limit: mockSiteSelectLimit,
        }),
      }),
    }),
  }),
}));

vi.mock("@/server/rate-limit", () => ({
  checkSharedRateLimit: mockCheckSharedRateLimit,
  recordSharedFailure: mockRecordSharedFailure,
}));

vi.mock("@/server/sites/health-check", () => ({
  runSiteHealthCheck: mockRunSiteHealthCheck,
}));

vi.mock("@/server/sites/snapshot", () => ({
  fetchAndCacheSiteSnapshot: mockFetchAndCacheSiteSnapshot,
}));

import { POST } from "./route";

describe("POST /api/sites/[slug]/refresh", () => {
  beforeEach(() => {
    mockHasDatabaseUrl.mockReturnValue(true);
    mockGetAdminSession.mockResolvedValue({
      adminId: "adm_1",
      username: "admin",
      mustChangePassword: false,
      sessionVersion: 1,
    });
    mockSiteSelectLimit.mockResolvedValue([
      {
        id: "site_1",
        slug: "mutano-contas",
        healthUrl: "https://mutanocontas.vercel.app/api/health",
        healthExpectedStatus: 200,
        snapshotUrl: "https://mutanocontas.vercel.app/api/pulse/snapshot",
        snapshotSecretEnc: "v1.abc",
      },
    ]);
    mockCheckSharedRateLimit.mockResolvedValue({
      allowed: true,
      count: 0,
      resetAt: new Date(Date.now() + 60_000),
    });
    mockRecordSharedFailure.mockResolvedValue({
      count: 1,
      resetAt: new Date(Date.now() + 60_000),
    });
    mockRunSiteHealthCheck.mockResolvedValue({
      ok: true,
      statusCode: 200,
      latencyMs: 20,
      errorCode: null,
    });
    mockFetchAndCacheSiteSnapshot.mockResolvedValue({
      ok: true,
      latencyMs: 45,
      errorCode: null,
    });
  });

  it("returns 401 when unauthenticated or mustChangePassword is true", async () => {
    mockGetAdminSession.mockResolvedValueOnce(null);
    const req = new Request(
      "https://pulse.example.com/api/sites/mutano-contas/refresh",
      { method: "POST" },
    );
    const res1 = await POST(req, {
      params: Promise.resolve({ slug: "mutano-contas" }),
    });
    expect(res1.status).toBe(401);
    expect(res1.headers.get("Cache-Control")).toBe("no-store");

    mockGetAdminSession.mockResolvedValueOnce({
      adminId: "adm_1",
      username: "admin",
      mustChangePassword: true,
      sessionVersion: 1,
    });
    const res2 = await POST(req, {
      params: Promise.resolve({ slug: "mutano-contas" }),
    });
    expect(res2.status).toBe(401);
  });

  it("returns 429 when rate limit is exceeded", async () => {
    mockCheckSharedRateLimit.mockResolvedValueOnce({
      allowed: false,
      count: 10,
      resetAt: new Date(Date.now() + 30_000),
    });

    const req = new Request(
      "https://pulse.example.com/api/sites/mutano-contas/refresh",
      { method: "POST" },
    );
    const res = await POST(req, {
      params: Promise.resolve({ slug: "mutano-contas" }),
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockRunSiteHealthCheck).not.toHaveBeenCalled();
  });

  it("refreshes health and snapshot for authenticated admin", async () => {
    const req = new Request(
      "https://pulse.example.com/api/sites/mutano-contas/refresh",
      { method: "POST" },
    );
    const res = await POST(req, {
      params: Promise.resolve({ slug: "mutano-contas" }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockRecordSharedFailure).toHaveBeenCalledWith(
      "pulse:refresh:site_1",
      60_000,
    );
    expect(body).toEqual({
      ok: true,
      slug: "mutano-contas",
      health: {
        ok: true,
        statusCode: 200,
        latencyMs: 20,
        errorCode: null,
      },
      snapshot: {
        ok: true,
        latencyMs: 45,
        errorCode: null,
      },
    });
  });
});
