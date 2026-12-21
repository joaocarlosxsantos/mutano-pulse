import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockExecute, mockHasDatabaseUrl } = vi.hoisted(() => ({
  mockExecute: vi.fn(),
  mockHasDatabaseUrl: vi.fn(),
}));

vi.mock("@/db", () => ({
  hasDatabaseUrl: mockHasDatabaseUrl,
  getDb: () => ({
    transaction: async (
      callback: (tx: { execute: typeof mockExecute }) => Promise<void>,
    ) => {
      await callback({ execute: mockExecute });
    },
  }),
}));

import { GET } from "./route";

describe("GET /api/health", () => {
  beforeEach(() => {
    mockExecute.mockReset();
    mockHasDatabaseUrl.mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns 200 healthy with Cache-Control: no-store when DB responds", async () => {
    mockExecute.mockResolvedValue([]);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body).toEqual({ ok: true, status: "healthy" });
  });

  it("returns 503 unhealthy with Cache-Control: no-store when DATABASE_URL is missing", async () => {
    mockHasDatabaseUrl.mockReturnValue(false);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body).toEqual({ ok: false, status: "unhealthy" });
  });

  it("returns 503 unhealthy when DB query throws", async () => {
    mockExecute.mockRejectedValueOnce(new Error("connection refused"));

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body).toEqual({ ok: false, status: "unhealthy" });
  });

  it("returns 503 unhealthy when DB query times out after 3s", async () => {
    vi.useFakeTimers();
    mockExecute.mockImplementation(() => new Promise(() => {}));

    const responsePromise = GET();
    await vi.advanceTimersByTimeAsync(3_000);
    const response = await responsePromise;
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body).toEqual({ ok: false, status: "unhealthy" });
  });
});
