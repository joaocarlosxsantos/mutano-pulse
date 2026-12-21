import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSelectResult,
  mockOnConflictDoUpdate,
  mockInsertValues,
  mockHasDatabaseUrl,
} = vi.hoisted(() => ({
  mockSelectResult: vi.fn(),
  mockOnConflictDoUpdate: vi.fn(),
  mockInsertValues: vi.fn(),
  mockHasDatabaseUrl: vi.fn(),
}));

vi.mock("@/db", () => ({
  hasDatabaseUrl: mockHasDatabaseUrl,
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => {
          const promise = mockSelectResult();
          return Object.assign(promise, {
            limit: () => mockSelectResult(),
          });
        },
      }),
    }),
    insert: () => ({
      values: (vals: unknown) => {
        mockInsertValues(vals);
        return {
          onConflictDoUpdate: mockOnConflictDoUpdate,
        };
      },
    }),
  }),
}));

import { _resetHitRateLimitForTests, OPTIONS, POST } from "./route";

const SAMPLE_SITE = {
  id: "site_1",
  allowedOrigins: ["https://mutanocontas.vercel.app"],
  routeMode: "auto",
  routeAllowlist: [],
};

describe("/api/v1/ingest/hit", () => {
  beforeEach(() => {
    _resetHitRateLimitForTests();
    mockHasDatabaseUrl.mockReturnValue(true);
    mockSelectResult.mockReset();
    mockInsertValues.mockReset();
    mockOnConflictDoUpdate.mockReset();
    mockOnConflictDoUpdate.mockResolvedValue(undefined);
  });

  it("handles OPTIONS preflight for allowed origin", async () => {
    mockSelectResult.mockResolvedValue([SAMPLE_SITE]);

    const req = new Request("https://pulse.example.com/api/v1/ingest/hit", {
      method: "OPTIONS",
      headers: { origin: "https://mutanocontas.vercel.app" },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://mutanocontas.vercel.app",
    );
    expect(res.headers.get("Vary")).toBe("Origin");
  });

  it("omits CORS headers on OPTIONS for disallowed origin", async () => {
    mockSelectResult.mockResolvedValue([SAMPLE_SITE]);

    const req = new Request("https://pulse.example.com/api/v1/ingest/hit", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example.com" },
    });

    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("accepts text/plain sendBeacon payload, normalizes route and upserts", async () => {
    mockSelectResult.mockResolvedValue([SAMPLE_SITE]);

    const req = new Request("https://pulse.example.com/api/v1/ingest/hit", {
      method: "POST",
      headers: {
        "content-type": "text/plain;charset=UTF-8",
        origin: "https://mutanocontas.vercel.app",
      },
      body: JSON.stringify({
        siteKey: "pk_pulse_12345678",
        path: "/contas/12345?tab=1#top",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://mutanocontas.vercel.app",
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        siteId: "site_1",
        route: "/contas/:id",
        views: 1,
      }),
    );
    expect(mockOnConflictDoUpdate).toHaveBeenCalledTimes(1);
  });

  it("returns 204 without writing when origin is disallowed", async () => {
    mockSelectResult.mockResolvedValue([SAMPLE_SITE]);

    const req = new Request("https://pulse.example.com/api/v1/ingest/hit", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://attacker.example.com",
      },
      body: JSON.stringify({
        siteKey: "pk_pulse_12345678",
        path: "/painel",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns 204 without writing when body exceeds 512 bytes", async () => {
    const req = new Request("https://pulse.example.com/api/v1/ingest/hit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        siteKey: "pk_pulse_12345678",
        path: "/" + "a".repeat(520),
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(204);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns 204 without oracle when siteKey does not exist", async () => {
    mockSelectResult.mockResolvedValue([]);

    const req = new Request("https://pulse.example.com/api/v1/ingest/hit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        siteKey: "pk_pulse_unknown",
        path: "/painel",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(204);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("cancels chunked stream and returns 204 when body exceeds 512 bytes without Content-Length", async () => {
    let canceled = false;
    let pulls = 0;
    const chunk = new Uint8Array(300).fill(97);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls <= 3) {
          controller.enqueue(chunk);
        } else {
          controller.close();
        }
      },
      cancel() {
        canceled = true;
      },
    });

    const req = new Request("https://pulse.example.com/api/v1/ingest/hit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit);

    const res = await POST(req);
    expect(res.status).toBe(204);
    expect(canceled).toBe(true);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});
