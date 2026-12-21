import { describe, expect, it } from "vitest";
import {
  buildCspHeader,
  buildSecurityHeaders,
  generateCspNonce,
} from "./security-policy";

describe("security-policy", () => {
  it("generates unique 32-byte base64 nonces", () => {
    const nonce1 = generateCspNonce();
    const nonce2 = generateCspNonce();

    expect(nonce1).not.toBe(nonce2);
    expect(Buffer.from(nonce1, "base64")).toHaveLength(32);
    expect(Buffer.from(nonce2, "base64")).toHaveLength(32);
  });

  it("builds strict CSP header with nonce and hardening directives", () => {
    const nonce = "test-nonce-123";
    const csp = buildCspHeader(nonce, { isDev: false });

    expect(csp).toContain(`script-src 'self' 'nonce-${nonce}'`);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("returns all required security headers", () => {
    const headers = buildSecurityHeaders("nonce-abc", { isDev: false });

    expect(headers["Content-Security-Policy"]).toContain("'nonce-nonce-abc'");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["X-Frame-Options"]).toBe("DENY");
  });
});
