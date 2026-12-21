import { describe, expect, it } from "vitest";
import { normalizeSiteRoute } from "./access-route";

describe("normalizeSiteRoute", () => {
  it("strips query/hash, collapses slashes and removes trailing slash", () => {
    expect(
      normalizeSiteRoute("/painel//contas/?tab=geral#topo", { mode: "auto" }),
    ).toBe("/painel/contas");
    expect(normalizeSiteRoute("/", { mode: "auto" })).toBe("/");
    expect(normalizeSiteRoute("/sobre/", { mode: "auto" })).toBe("/sobre");
  });

  it("rejects paths not starting with / or blocked prefixes/extensions", () => {
    expect(normalizeSiteRoute("painel", { mode: "auto" })).toBeNull();
    expect(normalizeSiteRoute("/api/health", { mode: "auto" })).toBeNull();
    expect(
      normalizeSiteRoute("/_next/static/chunk.js", { mode: "auto" }),
    ).toBeNull();
    expect(normalizeSiteRoute("/dashadmin/users", { mode: "auto" })).toBeNull();
    expect(normalizeSiteRoute("/admin", { mode: "auto" })).toBeNull();
    expect(normalizeSiteRoute("/favicon.ico", { mode: "auto" })).toBeNull();
    expect(normalizeSiteRoute("/logo.png", { mode: "auto" })).toBeNull();
  });

  it("rejects path traversal, encoded slashes/dots, backslashes and control chars", () => {
    const malicious = [
      "/api/../painel",
      "/./painel",
      "/painel/..",
      "/%2e%2e/admin",
      "/%2E/painel",
      "/painel%2f..%2fadmin",
      "/painel%2Fadmin",
      "/painel\\admin",
      "/painel%5cadmin",
      "/painel%5Cadmin",
      "/painel\x00",
      "/painel\n",
      "/painel\x7f",
    ];

    for (const raw of malicious) {
      expect(normalizeSiteRoute(raw, { mode: "auto" }), raw).toBeNull();
      expect(
        normalizeSiteRoute(raw, { mode: "allowlist", allowlist: ["/painel"] }),
        raw,
      ).toBeNull();
    }
  });

  it("replaces UUIDs, numeric IDs (>=2 digits) and cuids/hashes in auto mode", () => {
    expect(
      normalizeSiteRoute(
        "/contas/550e8400-e29b-41d4-a716-446655440000/detalhes",
        { mode: "auto" },
      ),
    ).toBe("/contas/:id/detalhes");

    expect(
      normalizeSiteRoute("/transacoes/12345/editar", { mode: "auto" }),
    ).toBe("/transacoes/:id/editar");

    expect(
      normalizeSiteRoute("/usuarios/cm4x9k2a10000l808abcd1234", {
        mode: "auto",
      }),
    ).toBe("/usuarios/:id");

    // Keeps normal slugs with hyphens intact
    expect(
      normalizeSiteRoute("/blog/relatorio-mensal-2026", { mode: "auto" }),
    ).toBe("/blog/relatorio-mensal-2026");
  });

  it("enforces max length <= 96 in auto mode", () => {
    const longPath = "/" + "a".repeat(120);
    const normalized = normalizeSiteRoute(longPath, { mode: "auto" });
    expect(normalized).not.toBeNull();
    expect(normalized!.length).toBeLessThanOrEqual(96);
  });

  it("matches exact and :id patterns in allowlist mode", () => {
    const allowlist = ["/", "/painel", "/contas/:id", "/blog/:id/comentarios"];

    expect(
      normalizeSiteRoute("/painel?ok=1", { mode: "allowlist", allowlist }),
    ).toBe("/painel");
    expect(
      normalizeSiteRoute("/contas/abc-123", { mode: "allowlist", allowlist }),
    ).toBe("/contas/:id");
    expect(
      normalizeSiteRoute("/blog/meu-post/comentarios", {
        mode: "allowlist",
        allowlist,
      }),
    ).toBe("/blog/:id/comentarios");
    expect(
      normalizeSiteRoute("/desconhecida", { mode: "allowlist", allowlist }),
    ).toBeNull();
  });
});
