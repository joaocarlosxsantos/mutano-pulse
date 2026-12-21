import { describe, expect, it } from "vitest";
import robots from "./robots";

describe("SEO & robots", () => {
  it("blocks all crawlers from indexing Mutano Pulse", () => {
    const config = robots();
    expect(config).toEqual({
      rules: {
        userAgent: "*",
        disallow: ["/"],
      },
    });
  });
});
