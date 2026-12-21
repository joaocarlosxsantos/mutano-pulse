import { describe, expect, it } from "vitest";
import type { LookupFn } from "@/lib/ssrf";
import {
  applySiteOriginDefaults,
  buildIntegrationSnippets,
  generatePublicIngestKey,
  generateSiteId,
  SITE_COLOR_TOKENS,
  siteInputSchema,
  toSiteAdminView,
  validateSiteInput,
} from "./service";

const publicLookup: LookupFn = async () => [
  { address: "93.184.216.34", family: 4 },
];

const privateLookup: LookupFn = async () => [
  { address: "10.0.0.5", family: 4 },
];

function validRawInput(overrides?: Record<string, unknown>) {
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
    allowedOrigins: [
      "https://mutanocontas.vercel.app/painel?foo=1",
      "https://mutanocontas.vercel.app/",
      "https://app.mutano.dev",
    ],
    routeMode: "allowlist",
    routeAllowlist: ["/painel?x=1", "/conta/:id/", "/painel"],
    healthUrl: "https://mutanocontas.vercel.app/api/health",
    healthExpectedStatus: 200,
    snapshotUrl: "https://mutanocontas.vercel.app/api/pulse/snapshot",
    snapshotSecret: "segredo-super-seguro-123",
    clearSnapshotSecret: false,
    sortOrder: 1,
    ...overrides,
  };
}

describe("sites service", () => {
  it("generates prefixed IDs and public ingest keys with expected format", () => {
    const id = generateSiteId();
    const key = generatePublicIngestKey();

    expect(id).toMatch(/^site_[0-9a-f]{24}$/);
    expect(key).toMatch(/^pk_pulse_[0-9a-f]{32}$/);
    expect(SITE_COLOR_TOKENS).toEqual([
      "accent",
      "info",
      "warn",
      "ok",
      "danger",
      "neutral",
    ]);
  });

  it("normalizes and deduplicates allowedOrigins and routeAllowlist via Zod", () => {
    const parsed = siteInputSchema.safeParse(validRawInput());
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    expect(parsed.data.allowedOrigins).toEqual([
      "https://mutanocontas.vercel.app",
      "https://app.mutano.dev",
    ]);
    expect(parsed.data.routeAllowlist).toEqual(["/painel", "/conta/:id"]);
  });

  it("rejects invalid slug and short snapshotSecret", () => {
    const badSlug = siteInputSchema.safeParse(
      validRawInput({ slug: "Mutano Contas!" }),
    );
    expect(badSlug.success).toBe(false);

    const shortSecret = siteInputSchema.safeParse(
      validRawInput({ snapshotSecret: "curto" }),
    );
    expect(shortSecret.success).toBe(false);
  });

  it("blocks SSRF in baseUrl, healthUrl and snapshotUrl", async () => {
    const localhostBase = await validateSiteInput(
      validRawInput({ baseUrl: "http://127.0.0.1:3000" }),
      { allowHttpLocalhost: false, lookup: publicLookup },
    );
    expect(localhostBase.success).toBe(false);
    if (!localhostBase.success) {
      expect(localhostBase.fieldErrors.baseUrl).toBeDefined();
    }

    const metadataHealth = await validateSiteInput(
      validRawInput({ healthUrl: "https://169.254.169.254/latest/meta-data" }),
      { allowHttpLocalhost: false, lookup: publicLookup },
    );
    expect(metadataHealth.success).toBe(false);
    if (!metadataHealth.success) {
      expect(metadataHealth.fieldErrors.healthUrl).toBeDefined();
    }

    const privateDnsSnapshot = await validateSiteInput(
      validRawInput({ snapshotUrl: "https://internal.corp/api/pulse/snapshot" }),
      { allowHttpLocalhost: false, lookup: privateLookup },
    );
    expect(privateDnsSnapshot.success).toBe(false);
    if (!privateDnsSnapshot.success) {
      expect(privateDnsSnapshot.fieldErrors.snapshotUrl).toBeDefined();
    }

    const okResult = await validateSiteInput(validRawInput(), {
      allowHttpLocalhost: false,
      lookup: publicLookup,
    });
    expect(okResult.success).toBe(true);
  });

  it("maps SiteRow to SiteAdminView without exposing snapshotSecretEnc", () => {
    const now = new Date("2026-12-21T12:00:00.000Z");
    const viewWithSecret = toSiteAdminView({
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
      snapshotSecretEnc: "v1.iv.tag.cipher",
      capabilities: {
        access: true,
        health: true,
        users: true,
        productMetrics: true,
      },
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    });

    expect(viewWithSecret.hasSnapshotSecret).toBe(true);
    expect("snapshotSecretEnc" in viewWithSecret).toBe(false);

    const viewWithoutSecret = toSiteAdminView({
      id: "site_0123456789abcdef01234567",
      slug: "portfolio",
      name: "Portfolio",
      baseUrl: "https://joao.dev",
      colorToken: "info",
      active: true,
      publicIngestKey: "pk_pulse_abcdef0123456789abcdef0123456789",
      allowedOrigins: ["https://joao.dev"],
      routeMode: "auto",
      routeAllowlist: [],
      healthUrl: null,
      healthExpectedStatus: 200,
      snapshotUrl: null,
      snapshotSecretEnc: null,
      capabilities: {
        access: true,
        health: false,
        users: false,
        productMetrics: false,
      },
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    });

    expect(viewWithoutSecret.hasSnapshotSecret).toBe(false);
    expect("snapshotSecretEnc" in viewWithoutSecret).toBe(false);
  });

  it("builds HTML, Next.js proxy/tracker, and snapshot contract snippets", () => {
    const snippets = buildIntegrationSnippets(
      {
        name: "Mutano Contas",
        slug: "mutano-contas",
        publicIngestKey: "pk_pulse_0123456789abcdef0123456789abcdef",
      },
      "https://pulse.mutano.dev/",
    );

    expect(snippets.ingestEndpoint).toBe(
      "https://pulse.mutano.dev/api/v1/ingest/hit",
    );
    expect(snippets.htmlSnippet).toContain("navigator.sendBeacon");
    expect(snippets.htmlSnippet).toContain("text/plain");
    expect(snippets.htmlSnippet).toContain(
      "pk_pulse_0123456789abcdef0123456789abcdef",
    );
    expect(snippets.nextProxySnippet).toContain("/api/pulse/hit");
    expect(snippets.nextTrackerSnippet).toContain("PulseTracker");
    expect(snippets.snapshotContractSnippet).toContain("/api/pulse/snapshot");
    expect(snippets.snapshotContractSnippet).toContain('"schemaVersion": 1');
  });

  it("derives allowedOrigins, healthUrl and snapshotUrl from baseUrl origin when empty", async () => {
    const result = await validateSiteInput(
      validRawInput({
        baseUrl: "https://app.example.com/painel/?tab=1#top",
        allowedOrigins: [],
        healthUrl: "",
        snapshotUrl: "   ",
      }),
      { allowHttpLocalhost: false, lookup: publicLookup },
    );

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.data.allowedOrigins).toEqual(["https://app.example.com"]);
    expect(result.data.healthUrl).toBe("https://app.example.com/api/health");
    expect(result.data.snapshotUrl).toBe(
      "https://app.example.com/api/pulse/snapshot",
    );
  });

  it("respects capabilities when deriving origin defaults", async () => {
    const staticSite = await validateSiteInput(
      validRawInput({
        baseUrl: "https://static.example.com/",
        capabilities: {
          access: true,
          health: true,
          users: false,
          productMetrics: false,
        },
        allowedOrigins: [],
        healthUrl: null,
        snapshotUrl: null,
      }),
      { allowHttpLocalhost: false, lookup: publicLookup },
    );

    expect(staticSite.success).toBe(true);
    if (staticSite.success) {
      expect(staticSite.data.allowedOrigins).toEqual([
        "https://static.example.com",
      ]);
      expect(staticSite.data.healthUrl).toBe(
        "https://static.example.com/api/health",
      );
      expect(staticSite.data.snapshotUrl).toBeNull();
    }

    const noHealthOrAccess = await validateSiteInput(
      validRawInput({
        baseUrl: "https://metrics.example.com",
        capabilities: {
          access: false,
          health: false,
          users: false,
          productMetrics: true,
        },
        allowedOrigins: [],
        healthUrl: "",
        snapshotUrl: "",
      }),
      { allowHttpLocalhost: false, lookup: publicLookup },
    );

    expect(noHealthOrAccess.success).toBe(true);
    if (noHealthOrAccess.success) {
      expect(noHealthOrAccess.data.allowedOrigins).toEqual([]);
      expect(noHealthOrAccess.data.healthUrl).toBeNull();
      expect(noHealthOrAccess.data.snapshotUrl).toBe(
        "https://metrics.example.com/api/pulse/snapshot",
      );
    }
  });

  it("preserves explicit user-provided values instead of overwriting with defaults", async () => {
    const result = await validateSiteInput(
      validRawInput({
        baseUrl: "https://app.example.com/painel",
        allowedOrigins: ["https://custom-origin.example.com"],
        healthUrl: "https://app.example.com/healthz",
        snapshotUrl: "https://api.example.com/custom-snapshot",
      }),
      { allowHttpLocalhost: false, lookup: publicLookup },
    );

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.data.allowedOrigins).toEqual([
      "https://custom-origin.example.com",
    ]);
    expect(result.data.healthUrl).toBe("https://app.example.com/healthz");
    expect(result.data.snapshotUrl).toBe(
      "https://api.example.com/custom-snapshot",
    );
  });

  it("does not derive defaults when baseUrl fails anti-SSRF and still blocks unsafe explicit URLs", async () => {
    const unsafeBase = await validateSiteInput(
      validRawInput({
        baseUrl: "http://127.0.0.1:3000/app",
        allowedOrigins: [],
        healthUrl: "",
        snapshotUrl: "",
      }),
      { allowHttpLocalhost: false, lookup: publicLookup },
    );

    expect(unsafeBase.success).toBe(false);
    if (!unsafeBase.success) {
      expect(unsafeBase.fieldErrors.baseUrl).toBeDefined();
      expect(unsafeBase.fieldErrors.healthUrl).toBeUndefined();
      expect(unsafeBase.fieldErrors.snapshotUrl).toBeUndefined();
    }

    const unsafeExplicitHealth = await validateSiteInput(
      validRawInput({
        baseUrl: "https://app.example.com",
        allowedOrigins: [],
        healthUrl: "https://internal.corp/api/health",
        snapshotUrl: "",
      }),
      {
        allowHttpLocalhost: false,
        lookup: async (hostname) => {
          if (hostname === "internal.corp") {
            return [{ address: "10.0.0.5", family: 4 }];
          }
          return [{ address: "93.184.216.34", family: 4 }];
        },
      },
    );

    expect(unsafeExplicitHealth.success).toBe(false);
    if (!unsafeExplicitHealth.success) {
      expect(unsafeExplicitHealth.fieldErrors.healthUrl).toBeDefined();
    }

    const parsed = siteInputSchema.parse(
      validRawInput({
        baseUrl: "https://app.example.com/sub/",
        allowedOrigins: [],
        healthUrl: "",
        snapshotUrl: "",
      }),
    );
    const applied = applySiteOriginDefaults(parsed);
    expect(applied.allowedOrigins).toEqual(["https://app.example.com"]);
    expect(applied.healthUrl).toBe("https://app.example.com/api/health");
    expect(applied.snapshotUrl).toBe(
      "https://app.example.com/api/pulse/snapshot",
    );
  });
});
