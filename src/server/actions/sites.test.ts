import { beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret } from "@/lib/crypto";

const mockRequireAdminSession = vi.fn();
const mockRevalidatePath = vi.fn();
const mockRunSiteHealthCheck = vi.fn();
const mockFetchAndCacheSiteSnapshot = vi.fn();
const mockAssertSafeExternalUrl = vi.fn();
const mockGetDb = vi.fn();
const mockHasDatabaseUrl = vi.fn();

vi.mock("@/server/admin/auth", () => ({
  requireAdminSession: () => mockRequireAdminSession(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
}));

vi.mock("@/server/sites/health-check", () => ({
  runSiteHealthCheck: (site: unknown) => mockRunSiteHealthCheck(site),
}));

vi.mock("@/server/sites/snapshot", () => ({
  fetchAndCacheSiteSnapshot: (site: unknown) =>
    mockFetchAndCacheSiteSnapshot(site),
}));

vi.mock("@/lib/ssrf", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ssrf")>(
    "@/lib/ssrf",
  );
  return {
    ...actual,
    assertSafeExternalUrl: (url: string, opts?: unknown) =>
      mockAssertSafeExternalUrl(url, opts),
  };
});

vi.mock("@/db", () => ({
  getDb: () => mockGetDb(),
  hasDatabaseUrl: () => mockHasDatabaseUrl(),
}));

import {
  createSiteAction,
  rotateSiteIngestKeyAction,
  testSiteConnectionAction,
  toggleSiteActiveAction,
  updateSiteAction,
} from "./sites";

const TEST_ENCRYPTION_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function makeSiteRow(overrides?: Record<string, unknown>) {
  const now = new Date("2026-12-21T12:00:00.000Z");
  return {
    id: "site_0123456789abcdef01234567",
    slug: "mutano-contas",
    name: "Mutano Contas",
    baseUrl: "https://mutanocontas.vercel.app",
    colorToken: "accent",
    active: true,
    publicIngestKey: "pk_pulse_0123456789abcdef0123456789abcdef",
    allowedOrigins: ["https://mutanocontas.vercel.app"],
    routeMode: "auto",
    routeAllowlist: [],
    healthUrl: "https://mutanocontas.vercel.app/api/health",
    healthExpectedStatus: 200,
    snapshotUrl: "https://mutanocontas.vercel.app/api/pulse/snapshot",
    snapshotSecretEnc: null as string | null,
    capabilities: {
      access: true,
      health: true,
      users: true,
      productMetrics: true,
    },
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function basePayload(overrides?: Record<string, unknown>) {
  return {
    name: "Mutano Contas",
    slug: "mutano-contas",
    baseUrl: "https://mutanocontas.vercel.app",
    colorToken: "accent",
    capabilities: {
      access: true,
      health: true,
      users: true,
      productMetrics: true,
    },
    allowedOrigins: ["https://mutanocontas.vercel.app"],
    routeMode: "auto",
    routeAllowlist: [],
    healthUrl: "https://mutanocontas.vercel.app/api/health",
    healthExpectedStatus: 200,
    snapshotUrl: "https://mutanocontas.vercel.app/api/pulse/snapshot",
    snapshotSecret: "",
    clearSnapshotSecret: false,
    sortOrder: 0,
    ...overrides,
  };
}

describe("sites server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.APP_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    mockHasDatabaseUrl.mockReturnValue(true);
    mockRequireAdminSession.mockResolvedValue({
      adminId: "admin_1",
      username: "admin",
      mustChangePassword: false,
      sessionVersion: 1,
    });
    mockAssertSafeExternalUrl.mockImplementation(async (rawUrl: string) => ({
      url: new URL(rawUrl),
      addresses: [{ address: "93.184.216.34", family: 4 }],
    }));
  });

  it("enforces requireAdminSession across all site actions", async () => {
    mockRequireAdminSession.mockRejectedValue(new Error("NEXT_REDIRECT:/login"));

    await expect(createSiteAction(basePayload())).rejects.toThrow(
      "NEXT_REDIRECT:/login",
    );
    await expect(updateSiteAction("site_1", basePayload())).rejects.toThrow(
      "NEXT_REDIRECT:/login",
    );
    await expect(toggleSiteActiveAction("site_1", false)).rejects.toThrow(
      "NEXT_REDIRECT:/login",
    );
    await expect(rotateSiteIngestKeyAction("site_1")).rejects.toThrow(
      "NEXT_REDIRECT:/login",
    );
    await expect(testSiteConnectionAction("site_1")).rejects.toThrow(
      "NEXT_REDIRECT:/login",
    );
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it("encrypts snapshotSecret with site.id as AAD on createSiteAction", async () => {
    let insertedValues: Record<string, unknown> | undefined;

    mockGetDb.mockReturnValue({
      insert: () => ({
        values: (vals: Record<string, unknown>) => {
          insertedValues = vals;
          return {
            returning: async () => [
              makeSiteRow({
                id: vals.id,
                publicIngestKey: vals.publicIngestKey,
                snapshotSecretEnc: vals.snapshotSecretEnc,
              }),
            ],
          };
        },
      }),
    });

    const result = await createSiteAction(
      basePayload({ snapshotSecret: "super-secret-token-12345" }),
    );

    expect(result.ok).toBe(true);
    expect(result.data?.hasSnapshotSecret).toBe(true);
    expect("snapshotSecretEnc" in (result.data ?? {})).toBe(false);
    expect(typeof insertedValues?.snapshotSecretEnc).toBe("string");

    const decrypted = decryptSecret(
      String(insertedValues?.snapshotSecretEnc),
      String(insertedValues?.id),
    );
    expect(decrypted).toBe("super-secret-token-12345");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/sites");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/");
  });

  it("preserves existing snapshotSecretEnc when editing with empty secret and clears when clearSnapshotSecret=true", async () => {
    const existingEnc = "v1.existing.tag.cipher";
    let updatedPayload: Record<string, unknown> | undefined;

    mockGetDb.mockReturnValue({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              { id: "site_0123456789abcdef01234567", snapshotSecretEnc: existingEnc },
            ],
          }),
        }),
      }),
      update: () => ({
        set: (vals: Record<string, unknown>) => {
          updatedPayload = vals;
          return {
            where: () => ({
              returning: async () => [
                makeSiteRow({ snapshotSecretEnc: vals.snapshotSecretEnc }),
              ],
            }),
          };
        },
      }),
    });

    const preserveRes = await updateSiteAction(
      "site_0123456789abcdef01234567",
      basePayload({ snapshotSecret: "", clearSnapshotSecret: false }),
    );
    expect(preserveRes.ok).toBe(true);
    expect(updatedPayload?.snapshotSecretEnc).toBe(existingEnc);
    expect(preserveRes.data?.hasSnapshotSecret).toBe(true);

    const clearRes = await updateSiteAction(
      "site_0123456789abcdef01234567",
      basePayload({ snapshotSecret: "", clearSnapshotSecret: true }),
    );
    expect(clearRes.ok).toBe(true);
    expect(updatedPayload?.snapshotSecretEnc).toBeNull();
    expect(clearRes.data?.hasSnapshotSecret).toBe(false);
  });

  it("rotates publicIngestKey via rotateSiteIngestKeyAction", async () => {
    let rotatedKey = "";
    mockGetDb.mockReturnValue({
      update: () => ({
        set: (vals: Record<string, unknown>) => {
          rotatedKey = String(vals.publicIngestKey);
          return {
            where: () => ({
              returning: async () => [
                makeSiteRow({ publicIngestKey: rotatedKey }),
              ],
            }),
          };
        },
      }),
    });

    const result = await rotateSiteIngestKeyAction("site_0123456789abcdef01234567");
    expect(result.ok).toBe(true);
    expect(rotatedKey).toMatch(/^pk_pulse_[0-9a-f]{32}$/);
    expect(result.data?.publicIngestKey).toBe(rotatedKey);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/sites");
  });

  it("tests connection and returns sanitized health and snapshot summary", async () => {
    mockGetDb.mockReturnValue({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                id: "site_0123456789abcdef01234567",
                healthUrl: "https://mutanocontas.vercel.app/api/health",
                healthExpectedStatus: 200,
                snapshotUrl: "https://mutanocontas.vercel.app/api/pulse/snapshot",
                snapshotSecretEnc: "v1.iv.tag.cipher",
              },
            ],
          }),
        }),
      }),
    });

    mockRunSiteHealthCheck.mockResolvedValue({
      ok: true,
      statusCode: 200,
      latencyMs: 42,
      errorCode: null,
    });
    mockFetchAndCacheSiteSnapshot.mockResolvedValue({
      ok: true,
      latencyMs: 88,
      errorCode: null,
      snapshot: {
        schemaVersion: 1,
        generatedAt: "2026-12-21T12:00:00.000Z",
        health: { dbOk: true, latencyMs: 10 },
      },
    });

    const result = await testSiteConnectionAction("site_0123456789abcdef01234567");
    expect(result.ok).toBe(true);
    expect(result.data).toEqual({
      health: {
        ok: true,
        statusCode: 200,
        latencyMs: 42,
        errorCode: null,
      },
      snapshot: {
        ok: true,
        latencyMs: 88,
        errorCode: null,
      },
    });
    expect("snapshot" in (result.data?.snapshot ?? {})).toBe(false);
  });

  it("applies origin-derived defaults when fields are empty in createSiteAction and updateSiteAction", async () => {
    let insertedValues: Record<string, unknown> | undefined;
    let updatedValues: Record<string, unknown> | undefined;

    mockGetDb.mockReturnValue({
      insert: () => ({
        values: (vals: Record<string, unknown>) => {
          insertedValues = vals;
          return {
            returning: async () => [
              makeSiteRow({
                id: vals.id,
                baseUrl: vals.baseUrl,
                allowedOrigins: vals.allowedOrigins,
                healthUrl: vals.healthUrl,
                snapshotUrl: vals.snapshotUrl,
                capabilities: vals.capabilities,
              }),
            ],
          };
        },
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              { id: "site_0123456789abcdef01234567", snapshotSecretEnc: null },
            ],
          }),
        }),
      }),
      update: () => ({
        set: (vals: Record<string, unknown>) => {
          updatedValues = vals;
          return {
            where: () => ({
              returning: async () => [
                makeSiteRow({
                  baseUrl: vals.baseUrl,
                  allowedOrigins: vals.allowedOrigins,
                  healthUrl: vals.healthUrl,
                  snapshotUrl: vals.snapshotUrl,
                  capabilities: vals.capabilities,
                }),
              ],
            }),
          };
        },
      }),
    });

    const createRes = await createSiteAction(
      basePayload({
        baseUrl: "https://novo.example.com/app/",
        allowedOrigins: [],
        healthUrl: "",
        snapshotUrl: "",
      }),
    );

    expect(createRes.ok).toBe(true);
    expect(insertedValues?.allowedOrigins).toEqual(["https://novo.example.com"]);
    expect(insertedValues?.healthUrl).toBe(
      "https://novo.example.com/api/health",
    );
    expect(insertedValues?.snapshotUrl).toBe(
      "https://novo.example.com/api/pulse/snapshot",
    );

    const updateRes = await updateSiteAction(
      "site_0123456789abcdef01234567",
      basePayload({
        baseUrl: "https://editado.example.com/painel/",
        allowedOrigins: [],
        healthUrl: "",
        snapshotUrl: "",
        capabilities: {
          access: true,
          health: true,
          users: false,
          productMetrics: false,
        },
      }),
    );

    expect(updateRes.ok).toBe(true);
    expect(updatedValues?.allowedOrigins).toEqual([
      "https://editado.example.com",
    ]);
    expect(updatedValues?.healthUrl).toBe(
      "https://editado.example.com/api/health",
    );
    expect(updatedValues?.snapshotUrl).toBeNull();
  });
});
