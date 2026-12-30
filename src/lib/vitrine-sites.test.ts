import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VITRINE_SITES } from "./vitrine-sites";

describe("vitrine-sites manifest", () => {
  it("contém URLs https válidas e únicas para todos os sites", () => {
    expect(VITRINE_SITES).toHaveLength(9);

    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();

    for (const site of VITRINE_SITES) {
      expect(site.id.trim().length).toBeGreaterThan(0);
      expect(site.name.trim().length).toBeGreaterThan(0);
      expect(site.previewAlt.trim().length).toBeGreaterThan(0);

      expect(seenIds.has(site.id)).toBe(false);
      seenIds.add(site.id);

      const parsed = new URL(site.url);
      expect(parsed.protocol).toBe("https:");
      expect(seenUrls.has(parsed.href)).toBe(false);
      seenUrls.add(parsed.href);
    }
  });

  it("referencia previews únicos que existem em public/", () => {
    const publicDir = path.resolve(process.cwd(), "public");
    const seenPreviews = new Set<string>();

    for (const site of VITRINE_SITES) {
      expect(site.previewImage.startsWith("/previews/")).toBe(true);
      expect(seenPreviews.has(site.previewImage)).toBe(false);
      seenPreviews.add(site.previewImage);

      const relativePath = site.previewImage.replace(/^\/+/, "");
      const filePath = path.join(publicDir, relativePath);
      expect(fs.existsSync(filePath), `Preview ausente: ${filePath}`).toBe(
        true,
      );
      expect(fs.statSync(filePath).size).toBeGreaterThan(0);
    }
  });
});
