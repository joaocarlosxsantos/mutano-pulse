import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SiteHealthStatus } from "@/server/dashboard/metrics";
import { SITE_STATUS_META } from "./color-tokens";

describe("color-tokens", () => {
  it("defines valid badgeClass, dotClass and label for every SiteHealthStatus", () => {
    const statuses: SiteHealthStatus[] = [
      "online",
      "degraded",
      "offline",
      "unconfigured",
    ];

    for (const status of statuses) {
      const meta = SITE_STATUS_META[status];
      expect(meta).toBeDefined();
      expect(typeof meta.badgeClass).toBe("string");
      expect(meta.badgeClass.length).toBeGreaterThan(0);
      expect(typeof meta.dotClass).toBe("string");
      expect(meta.dotClass.length).toBeGreaterThan(0);
      expect(typeof meta.label).toBe("string");
      expect(meta.label.length).toBeGreaterThan(0);
    }
  });

  it("does not contain a 'use client' directive so Server Components can import it safely", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "src/components/pulse/color-tokens.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/["']use client["']/);
  });
});
