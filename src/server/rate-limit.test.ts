import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  _resetMemoryRateLimitForTests,
  checkSharedRateLimit,
  clearSharedFailures,
  extractClientIp,
  hashIpShort,
  recordSharedFailure,
} from "./rate-limit";

describe("rate-limit", () => {
  const originalDbUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    delete process.env.DATABASE_URL;
    _resetMemoryRateLimitForTests();
  });

  afterEach(() => {
    if (originalDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDbUrl;
    }
  });

  it("extracts client IP following header priority", () => {
    expect(
      extractClientIp(
        new Headers({
          "x-vercel-forwarded-for": "203.0.113.10, 10.0.0.1",
          "x-real-ip": "198.51.100.2",
          "x-forwarded-for": "192.0.2.1, 192.0.2.2",
        }),
      ),
    ).toBe("203.0.113.10");

    expect(
      extractClientIp(
        new Headers({
          "x-real-ip": "198.51.100.2",
          "x-forwarded-for": "192.0.2.1, 192.0.2.2",
        }),
      ),
    ).toBe("198.51.100.2");

    expect(
      extractClientIp(
        new Headers({
          "x-forwarded-for": "192.0.2.1, 192.0.2.99",
        }),
      ),
    ).toBe("192.0.2.99");

    expect(extractClientIp(new Headers())).toBe("127.0.0.1");
  });

  it("hashes IP to 16 hex characters deterministically", () => {
    const hash1 = hashIpShort("203.0.113.10");
    const hash2 = hashIpShort("203.0.113.10");
    const hash3 = hashIpShort("203.0.113.11");

    expect(hash1).toMatch(/^[a-f0-9]{16}$/);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hash3);
  });

  it("enforces failure limits, resets after window, and clears failures", async () => {
    const key = "pulse:login:admin";
    const windowMs = 15 * 60_000;
    const t0 = 1_700_000_000_000;

    expect((await checkSharedRateLimit(key, 3, windowMs, t0)).allowed).toBe(
      true,
    );

    await recordSharedFailure(key, windowMs, t0 + 1_000);
    await recordSharedFailure(key, windowMs, t0 + 2_000);
    expect(
      (await checkSharedRateLimit(key, 3, windowMs, t0 + 3_000)).allowed,
    ).toBe(true);

    await recordSharedFailure(key, windowMs, t0 + 4_000);
    const blocked = await checkSharedRateLimit(key, 3, windowMs, t0 + 5_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.count).toBe(3);

    // After window expires, limit resets
    const afterWindow = await checkSharedRateLimit(
      key,
      3,
      windowMs,
      t0 + windowMs + 2_000,
    );
    expect(afterWindow.allowed).toBe(true);
    expect(afterWindow.count).toBe(0);

    // Clear failures explicitly
    await recordSharedFailure(key, windowMs, t0 + windowMs + 3_000);
    await recordSharedFailure(key, windowMs, t0 + windowMs + 4_000);
    await recordSharedFailure(key, windowMs, t0 + windowMs + 5_000);
    expect(
      (await checkSharedRateLimit(key, 3, windowMs, t0 + windowMs + 6_000))
        .allowed,
    ).toBe(false);

    await clearSharedFailures(key);
    expect(
      (await checkSharedRateLimit(key, 3, windowMs, t0 + windowMs + 7_000))
        .allowed,
    ).toBe(true);
  });
});
