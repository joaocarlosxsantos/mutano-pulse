import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockHasDatabaseUrl,
  mockSitesSelect,
  mockCacheSelect,
  mockDeleteWhere,
  mockRunSiteHealthCheck,
  mockFetchAndCacheSiteSnapshot,
} = vi.hoisted(() => ({
  mockHasDatabaseUrl: vi.fn(),
  mockSitesSelect: vi.fn(),
  mockCacheSelect: vi.fn(),
  mockDeleteWhere: vi.fn(),
  mockRunSiteHealthCheck: vi.fn(),
  mockFetchAndCacheSiteSnapshot: vi.fn(),
}));

vi.mock("@/db", () => ({
  hasDatabaseUrl: mockHasDatabaseUrl,
  getDb: () => ({
    select: () => ({
      from: (table: unknown) => {
        if (table && typeof table === "object" && "fetchedAt" in table) {
          return mockCacheSelect();
        }
        return {
          where: () => mockSitesSelect(),
        };
      },
    }),
    delete: () => ({
      where: mockDeleteWhere,
    }),
  }),
}));

vi.mock("@/server/sites/health-check", () => ({
  runSiteHealthCheck: mockRunSiteHealthCheck,
}));

vi.mock("@/server/sites/snapshot", () => ({
  SNAPSHOT_CACHE_TTL_MS: 5 * 60_000,
  fetchAndCacheSiteSnapshot: mockFetchAndCacheSiteSnapshot,
}));

import { GET, POST } from "./route";

const VALID_CRON_SECRET = "a".repeat(32);

describe("POST /api/cron/health", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", VALID_CRON_SECRET);
    mockHasDatabaseUrl.mockReturnValue(true);
    mockSitesSelect.mockReset();
    mockCacheSelect.mockReset();
    mockDeleteWhere.mockReset();
    mockDeleteWhere.mockResolvedValue(undefined);
    mockRunSiteHealthCheck.mockReset();
    mockFetchAndCacheSiteSnapshot.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns 401 when CRON_SECRET is missing, placeholder, or bearer token is wrong", async () => {
    const badAuthReq = new Request("https://pulse.example.com/api/cron/health", {
      method: "POST",
      headers: { authorization: "Bearer wrong-token" },
    });
    const res1 = await POST(badAuthReq);
    expect(res1.status).toBe(401);
    expect(res1.headers.get("Cache-Control")).toBe("no-store");

    vi.stubEnv("CRON_SECRET", "change-me-in-production-to-a-long-secret");
    const placeholderReq = new Request(
      "https://pulse.example.com/api/cron/health",
      {
        method: "POST",
        headers: {
          authorization: "Bearer change-me-in-production-to-a-long-secret",
        },
      },
    );
    const res2 = await POST(placeholderReq);
    expect(res2.status).toBe(401);
  });

  it("runs health checks, refreshes only expired snapshots, and prunes >90d checks", async () => {
    mockSitesSelect.mockResolvedValue([
      {
        id: "site_fresh",
        healthUrl: "https://fresh.example.com/api/health",
        healthExpectedStatus: 200,
        snapshotUrl: "https://fresh.example.com/api/pulse/snapshot",
        snapshotSecretEnc: "v1.abc",
      },
      {
        id: "site_stale",
        healthUrl: "https://stale.example.com/api/health",
        healthExpectedStatus: 200,
        snapshotUrl: "https://stale.example.com/api/pulse/snapshot",
        snapshotSecretEnc: "v1.def",
      },
    ]);

    mockCacheSelect.mockResolvedValue([
      { siteId: "site_fresh", fetchedAt: new Date(Date.now() - 60_000) },
      { siteId: "site_stale", fetchedAt: new Date(Date.now() - 10 * 60_000) },
    ]);

    mockRunSiteHealthCheck.mockResolvedValue({
      ok: true,
      statusCode: 200,
      latencyMs: 25,
      errorCode: null,
    });
    mockFetchAndCacheSiteSnapshot.mockResolvedValue({
      ok: true,
      latencyMs: 40,
      errorCode: null,
    });

    const req = new Request("https://pulse.example.com/api/cron/health", {
      method: "POST",
      headers: { authorization: `Bearer ${VALID_CRON_SECRET}` },
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockRunSiteHealthCheck).toHaveBeenCalledTimes(2);
    expect(mockFetchAndCacheSiteSnapshot).toHaveBeenCalledTimes(1);
    expect(mockFetchAndCacheSiteSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ id: "site_stale" }),
    );
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(body).toMatchObject({
      ok: true,
      healthChecked: 2,
      healthOk: 2,
      snapshotsRefreshed: 1,
      snapshotsOk: 1,
    });
  });
});

describe("GET /api/cron/health (Vercel Cron)", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", VALID_CRON_SECRET);
    mockHasDatabaseUrl.mockReturnValue(true);
    mockSitesSelect.mockReset();
    mockCacheSelect.mockReset();
    mockDeleteWhere.mockReset();
    mockDeleteWhere.mockResolvedValue(undefined);
    mockRunSiteHealthCheck.mockReset();
    mockFetchAndCacheSiteSnapshot.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns 401 when GET request has invalid or missing bearer token", async () => {
    const req = new Request("https://pulse.example.com/api/cron/health", {
      method: "GET",
      headers: { authorization: "Bearer wrong-token" },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 200 and executes cron job on authorized GET request", async () => {
    mockSitesSelect.mockResolvedValue([
      {
        id: "site_vercel_cron",
        healthUrl: "https://cron.example.com/api/health",
        healthExpectedStatus: 200,
        snapshotUrl: null,
        snapshotSecretEnc: null,
      },
    ]);
    mockRunSiteHealthCheck.mockResolvedValue({
      ok: true,
      statusCode: 200,
      latencyMs: 18,
      errorCode: null,
    });

    const req = new Request("https://pulse.example.com/api/cron/health", {
      method: "GET",
      headers: { authorization: `Bearer ${VALID_CRON_SECRET}` },
    });
    const res = await GET(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockRunSiteHealthCheck).toHaveBeenCalledTimes(1);
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(body).toMatchObject({
      ok: true,
      healthChecked: 1,
      healthOk: 1,
      snapshotsRefreshed: 0,
      snapshotsOk: 0,
    });
  });
});
