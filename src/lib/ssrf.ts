import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export type SafeFetchErrorCode =
  | "ssrf_blocked"
  | "dns_blocked"
  | "redirect_blocked"
  | "timeout"
  | "body_too_large"
  | "bad_status"
  | "network_error";

export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;

  constructor(code: SafeFetchErrorCode, message?: string) {
    super(message ?? code);
    this.name = "SafeFetchError";
    this.code = code;
  }
}

export interface LookupAddress {
  address: string;
  family: number;
}

export type LookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<LookupAddress[]>;

export interface AssertSafeUrlOptions {
  allowHttpLocalhost?: boolean;
  lookup?: LookupFn;
}

export interface SafeFetchOptions extends AssertSafeUrlOptions {
  method?: string;
  headers?: HeadersInit;
  body?: BodyInit | null;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export const DEFAULT_FETCH_TIMEOUT_MS = 5_000;
export const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

function isPublicIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  const octets = parts.map((p) => Number(p));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }

  const [a, b] = octets;

  // 0.0.0.0/8 (this network)
  if (a === 0) return false;
  // 10.0.0.0/8 (private)
  if (a === 10) return false;
  // 100.64.0.0/10 (CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return false;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return false;
  // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 169 && b === 254) return false;
  // 172.16.0.0/12 (private)
  if (a === 172 && b >= 16 && b <= 31) return false;
  // 192.168.0.0/16 (private)
  if (a === 192 && b === 168) return false;
  // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved/broadcast)
  if (a >= 224) return false;

  return true;
}

function parseIpv6Groups(ip: string): number[] | null {
  if (ip.includes("%")) {
    return null;
  }

  let normalized = ip.toLowerCase();

  // Handle embedded IPv4 suffix (e.g., ::ffff:127.0.0.1)
  const lastColon = normalized.lastIndexOf(":");
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes(".")) {
    const ipv4Part = normalized.slice(lastColon + 1);
    if (!net.isIPv4(ipv4Part)) return null;
    const octets = ipv4Part.split(".").map((n) => Number(n));
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = normalized.split("::");
  if (doubleColonParts.length > 2) return null;

  let head: string[] = [];
  let tail: string[] = [];

  if (doubleColonParts.length === 2) {
    head = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
    tail = doubleColonParts[1] ? doubleColonParts[1].split(":") : [];
    const missing = 8 - (head.length + tail.length);
    if (missing < 1) return null;
    const zeros = new Array<string>(missing).fill("0");
    const full = [...head, ...zeros, ...tail];
    return parseHexGroups(full);
  }

  const parts = normalized.split(":");
  if (parts.length !== 8) return null;
  return parseHexGroups(parts);
}

function parseHexGroups(parts: string[]): number[] | null {
  const groups: number[] = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

function isPublicIpv6(ip: string): boolean {
  const groups = parseIpv6Groups(ip);
  if (!groups) return false;

  const isAllZeroPrefix =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0;

  // :: (unspecified) and ::1 (loopback)
  if (isAllZeroPrefix && groups[5] === 0 && groups[6] === 0) {
    if (groups[7] === 0 || groups[7] === 1) {
      return false;
    }
  }

  // IPv4-mapped IPv6 (::ffff:0:0/96)
  if (isAllZeroPrefix && groups[5] === 0xffff) {
    const ipv4 = `${(groups[6] >> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >> 8) & 0xff}.${groups[7] & 0xff}`;
    return isPublicIpv4(ipv4);
  }

  // IPv4-compatible IPv6 (::/96)
  if (isAllZeroPrefix && groups[5] === 0 && (groups[6] !== 0 || groups[7] !== 0)) {
    const ipv4 = `${(groups[6] >> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >> 8) & 0xff}.${groups[7] & 0xff}`;
    return isPublicIpv4(ipv4);
  }

  // fc00::/7 (Unique local addresses)
  if ((groups[0] & 0xfe00) === 0xfc00) return false;

  // fe80::/10 (Link-local)
  if ((groups[0] & 0xffc0) === 0xfe80) return false;

  // ff00::/8 (Multicast)
  if ((groups[0] & 0xff00) === 0xff00) return false;

  return true;
}

export function isPublicIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPublicIpv4(ip);
  if (version === 6) return isPublicIpv6(ip);
  return false;
}

export async function assertSafeExternalUrl(
  rawUrl: string,
  options?: AssertSafeUrlOptions,
): Promise<{ url: URL; addresses: LookupAddress[] }> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SafeFetchError("ssrf_blocked");
  }

  if (url.username || url.password) {
    throw new SafeFetchError("ssrf_blocked");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new SafeFetchError("ssrf_blocked");
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname) {
    throw new SafeFetchError("ssrf_blocked");
  }

  const allowHttpLocalhost =
    options?.allowHttpLocalhost ?? process.env.NODE_ENV === "development";
  const isLocalhost = hostname === "localhost" || hostname === "127.0.0.1";

  if (url.protocol === "http:") {
    if (!allowHttpLocalhost || !isLocalhost) {
      throw new SafeFetchError("ssrf_blocked");
    }
    return {
      url,
      addresses: [{ address: "127.0.0.1", family: 4 }],
    };
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion !== 0) {
    if (!isPublicIp(hostname)) {
      throw new SafeFetchError("ssrf_blocked");
    }
    return {
      url,
      addresses: [{ address: hostname, family: ipVersion }],
    };
  }

  const lookupFn: LookupFn =
    options?.lookup ??
    ((host, opts) => dnsLookup(host, opts) as Promise<LookupAddress[]>);
  let addresses: LookupAddress[];
  try {
    const resolved = await lookupFn(hostname, { all: true });
    addresses = Array.isArray(resolved) ? resolved : [resolved];
  } catch {
    throw new SafeFetchError("dns_blocked");
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new SafeFetchError("dns_blocked");
  }

  for (const entry of addresses) {
    if (!entry?.address || !isPublicIp(entry.address)) {
      throw new SafeFetchError("dns_blocked");
    }
  }

  return { url, addresses };
}

function headersToRecord(headersInit?: HeadersInit): Record<string, string> {
  if (!headersInit) return {};
  const record: Record<string, string> = {};
  const headers = new Headers(headersInit);
  headers.forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

function incomingHeadersToWebHeaders(
  incoming: http.IncomingHttpHeaders,
): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item);
      }
    } else {
      headers.set(key, value);
    }
  }
  return headers;
}

async function pinnedNodeRequest(
  url: URL,
  pinned: LookupAddress,
  options: {
    method: string;
    headers?: HeadersInit;
    body?: BodyInit | null;
    signal: AbortSignal;
    timeoutSignal: AbortSignal;
  },
): Promise<Response> {
  const isHttps = url.protocol === "https:";
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const family = pinned.family === 6 ? 6 : 4;

  const pinnedLookup = (
    _host: string,
    lookupOpts: unknown,
    callback: (...args: unknown[]) => void,
  ) => {
    if (
      typeof lookupOpts === "object" &&
      lookupOpts !== null &&
      "all" in lookupOpts &&
      (lookupOpts as { all?: boolean }).all
    ) {
      callback(null, [{ address: pinned.address, family }]);
      return;
    }
    callback(null, pinned.address, family);
  };

  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      if (err instanceof SafeFetchError) {
        reject(err);
        return;
      }
      if (
        options.timeoutSignal.aborted ||
        (err instanceof Error &&
          (err.name === "TimeoutError" || err.name === "AbortError"))
      ) {
        reject(new SafeFetchError("timeout"));
        return;
      }
      reject(new SafeFetchError("network_error"));
    };

    const reqOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname,
      port: url.port ? Number(url.port) : isHttps ? 443 : 80,
      path: `${url.pathname}${url.search}`,
      method: options.method,
      headers: headersToRecord(options.headers),
      signal: options.signal,
      lookup: pinnedLookup as unknown as http.RequestOptions["lookup"],
      ...(isHttps && net.isIP(hostname) === 0 ? { servername: hostname } : {}),
    };

    const transport = isHttps ? https : http;
    const req = transport.request(reqOptions, (res) => {
      const statusCode = res.statusCode ?? 500;
      if (statusCode >= 300 && statusCode < 400) {
        res.destroy();
        fail(new SafeFetchError("redirect_blocked"));
        return;
      }

      if (settled) {
        res.destroy();
        return;
      }
      settled = true;

      const webHeaders = incomingHeadersToWebHeaders(res.headers);
      if (
        statusCode === 204 ||
        statusCode === 205 ||
        statusCode === 304 ||
        (statusCode >= 100 && statusCode < 200)
      ) {
        res.resume();
        resolve(
          new Response(null, {
            status: statusCode,
            statusText: res.statusMessage ?? "",
            headers: webHeaders,
          }),
        );
        return;
      }

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          res.on("data", (chunk: Buffer) => {
            controller.enqueue(new Uint8Array(chunk));
          });
          res.on("end", () => {
            controller.close();
          });
          res.on("error", (err) => {
            controller.error(err);
          });
        },
        cancel() {
          res.destroy();
        },
      });

      resolve(
        new Response(stream, {
          status: statusCode,
          statusText: res.statusMessage ?? "",
          headers: webHeaders,
        }),
      );
    });

    req.on("error", fail);

    if (options.body !== undefined && options.body !== null) {
      if (typeof options.body === "string" || options.body instanceof Uint8Array) {
        req.write(options.body);
      }
    }
    req.end();
  });
}

export async function safeFetch(
  rawUrl: string,
  options?: SafeFetchOptions,
): Promise<Response> {
  const { url, addresses } = await assertSafeExternalUrl(rawUrl, options);

  const timeoutMs = Math.min(
    Math.max(1, options?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS),
    DEFAULT_FETCH_TIMEOUT_MS,
  );

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = options?.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  if (options?.fetchImpl) {
    let response: Response;
    try {
      response = await options.fetchImpl(url.toString(), {
        method: options.method ?? "GET",
        headers: options.headers,
        body: options.body,
        redirect: "manual",
        signal,
      });
    } catch (err) {
      if (
        timeoutSignal.aborted ||
        (err instanceof Error &&
          (err.name === "TimeoutError" || err.name === "AbortError"))
      ) {
        throw new SafeFetchError("timeout");
      }
      throw new SafeFetchError("network_error");
    }

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      throw new SafeFetchError("redirect_blocked");
    }

    return response;
  }

  return pinnedNodeRequest(url, addresses[0], {
    method: options?.method ?? "GET",
    headers: options?.headers,
    body: options?.body,
    signal,
    timeoutSignal,
  });
}

export async function readBoundedText(
  response: Response,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES,
): Promise<string> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new SafeFetchError("body_too_large");
    }
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new SafeFetchError("body_too_large");
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new SafeFetchError("body_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8").decode(merged);
}
