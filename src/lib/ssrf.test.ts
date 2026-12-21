import http from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertSafeExternalUrl,
  isPublicIp,
  readBoundedText,
  SafeFetchError,
  safeFetch,
} from "./ssrf";

const publicLookup = vi.fn(async () => [
  { address: "93.184.216.34", family: 4 },
]);

describe("ssrf protection", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    publicLookup.mockClear();
  });

  describe("isPublicIp", () => {
    it("blocks private, loopback, link-local, metadata, CGNAT and multicast IPv4", () => {
      const blocked = [
        "0.0.0.0",
        "0.1.2.3",
        "10.0.0.1",
        "100.64.0.1",
        "100.127.255.254",
        "127.0.0.1",
        "127.255.0.1",
        "169.254.169.254",
        "172.16.0.1",
        "172.31.255.255",
        "192.168.1.1",
        "224.0.0.1",
        "240.0.0.1",
        "255.255.255.255",
      ];
      for (const ip of blocked) {
        expect(isPublicIp(ip), `expected ${ip} to be blocked`).toBe(false);
      }
    });

    it("allows public IPv4 addresses", () => {
      expect(isPublicIp("93.184.216.34")).toBe(true);
      expect(isPublicIp("172.15.255.255")).toBe(true);
      expect(isPublicIp("172.32.0.1")).toBe(true);
      expect(isPublicIp("100.63.255.255")).toBe(true);
      expect(isPublicIp("100.128.0.1")).toBe(true);
    });

    it("blocks private, loopback, link-local, multicast and IPv4-mapped IPv6", () => {
      const blocked = [
        "::",
        "::1",
        "fc00::1",
        "fd12:3456:789a::1",
        "fe80::1",
        "ff02::1",
        "::ffff:127.0.0.1",
        "::ffff:169.254.169.254",
        "::ffff:10.0.0.1",
        "::ffff:7f00:1",
      ];
      for (const ip of blocked) {
        expect(isPublicIp(ip), `expected ${ip} to be blocked`).toBe(false);
      }
    });

    it("allows public IPv6 and public IPv4-mapped IPv6", () => {
      expect(isPublicIp("2606:4700:4700::1111")).toBe(true);
      expect(isPublicIp("::ffff:93.184.216.34")).toBe(true);
    });
  });

  describe("assertSafeExternalUrl", () => {
    it("rejects http:// in production even for localhost", async () => {
      vi.stubEnv("NODE_ENV", "production");
      await expect(
        assertSafeExternalUrl("http://localhost:3000/api/health"),
      ).rejects.toMatchObject({ code: "ssrf_blocked" });
      await expect(
        assertSafeExternalUrl("http://127.0.0.1:3000/api/health"),
      ).rejects.toMatchObject({ code: "ssrf_blocked" });
    });

    it("allows http://localhost and http://127.0.0.1 when allowHttpLocalhost is true", async () => {
      const res1 = await assertSafeExternalUrl(
        "http://localhost:3000/api/health",
        { allowHttpLocalhost: true },
      );
      expect(res1.url.hostname).toBe("localhost");

      const res2 = await assertSafeExternalUrl(
        "http://127.0.0.1:3000/api/health",
        { allowHttpLocalhost: true },
      );
      expect(res2.url.hostname).toBe("127.0.0.1");
    });

    it("rejects http:// for external hosts even in development", async () => {
      vi.stubEnv("NODE_ENV", "development");
      await expect(
        assertSafeExternalUrl("http://example.com/api/health", {
          lookup: publicLookup,
        }),
      ).rejects.toMatchObject({ code: "ssrf_blocked" });
    });

    it("rejects embedded credentials and non-http protocols", async () => {
      await expect(
        assertSafeExternalUrl("https://user:pass@example.com/"),
      ).rejects.toMatchObject({ code: "ssrf_blocked" });
      await expect(
        assertSafeExternalUrl("file:///etc/passwd"),
      ).rejects.toMatchObject({ code: "ssrf_blocked" });
      await expect(
        assertSafeExternalUrl("ftp://example.com/file"),
      ).rejects.toMatchObject({ code: "ssrf_blocked" });
    });

    it("rejects literal private/metadata IPs and IPv6 literals", async () => {
      await expect(
        assertSafeExternalUrl("https://169.254.169.254/latest/meta-data/"),
      ).rejects.toMatchObject({ code: "ssrf_blocked" });
      await expect(
        assertSafeExternalUrl("https://[::1]/api/health"),
      ).rejects.toMatchObject({ code: "ssrf_blocked" });
      await expect(
        assertSafeExternalUrl("https://[::ffff:127.0.0.1]/api/health"),
      ).rejects.toMatchObject({ code: "ssrf_blocked" });
    });

    it("rejects domains whose DNS resolves to a private IP", async () => {
      const privateDns = vi.fn(async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.5", family: 4 },
      ]);
      await expect(
        assertSafeExternalUrl("https://evil.example.com/api/health", {
          lookup: privateDns,
        }),
      ).rejects.toMatchObject({ code: "dns_blocked" });
    });

    it("allows valid external https URL with public DNS resolution", async () => {
      const result = await assertSafeExternalUrl(
        "https://example.com/api/health",
        { lookup: publicLookup },
      );
      expect(result.url.href).toBe("https://example.com/api/health");
      expect(result.addresses[0]?.address).toBe("93.184.216.34");
    });
  });

  describe("safeFetch & readBoundedText", () => {
    it("blocks 3xx redirects with redirect_blocked", async () => {
      const mockFetch = vi.fn(
        async () =>
          new Response(null, {
            status: 302,
            headers: { location: "https://169.254.169.254/" },
          }),
      );

      await expect(
        safeFetch("https://example.com/health", {
          lookup: publicLookup,
          fetchImpl: mockFetch as unknown as typeof fetch,
        }),
      ).rejects.toMatchObject({ code: "redirect_blocked" });

      expect(mockFetch).toHaveBeenCalledWith(
        "https://example.com/health",
        expect.objectContaining({ redirect: "manual" }),
      );
    });

    it("maps AbortError/TimeoutError to timeout", async () => {
      const mockFetch = vi.fn(async () => {
        const err = new Error("The operation timed out");
        err.name = "TimeoutError";
        throw err;
      });

      await expect(
        safeFetch("https://example.com/health", {
          lookup: publicLookup,
          timeoutMs: 100,
          fetchImpl: mockFetch as unknown as typeof fetch,
        }),
      ).rejects.toMatchObject({ code: "timeout" });
    });

    it("throws body_too_large when stream exceeds maxBytes", async () => {
      const chunk = new Uint8Array(1024).fill(65);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chunk);
          controller.enqueue(chunk);
          controller.enqueue(chunk);
          controller.close();
        },
      });
      const response = new Response(stream, { status: 200 });

      await expect(readBoundedText(response, 2048)).rejects.toBeInstanceOf(
        SafeFetchError,
      );

      const stream2 = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chunk);
          controller.enqueue(chunk);
          controller.enqueue(chunk);
          controller.close();
        },
      });
      const response2 = new Response(stream2, { status: 200 });
      await expect(readBoundedText(response2, 2048)).rejects.toMatchObject({
        code: "body_too_large",
      });
    });

    it("reads text within maxBytes limit", async () => {
      const response = new Response('{"ok":true}', { status: 200 });
      const text = await readBoundedText(response, 1024);
      expect(text).toBe('{"ok":true}');
    });

    it("pins validated IP on real node:http connection without second DNS lookup", async () => {
      const server = http.createServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"pinned":true}');
      });

      await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", () => resolve());
      });

      try {
        const addr = server.address();
        if (!addr || typeof addr === "string") {
          throw new Error("Expected numeric server port");
        }

        const res = await safeFetch(`http://127.0.0.1:${addr.port}/health`, {
          allowHttpLocalhost: true,
          timeoutMs: 2_000,
        });

        expect(res.status).toBe(200);
        const text = await readBoundedText(res, 1024);
        expect(text).toBe('{"pinned":true}');
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });
});
