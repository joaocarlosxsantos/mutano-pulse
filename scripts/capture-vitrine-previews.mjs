import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const OUTPUT_DIR = path.resolve(import.meta.dirname, "../public/previews");
const TARGET_WIDTH = 960;
const TARGET_HEIGHT = 540;
const CAPTURE_WIDTH = 1280;
const CAPTURE_HEIGHT = 720;
const LOAD_TIMEOUT_MS = 25_000;
const REAL_TIME_SETTLE_MS = 4_000;

// Sites que exigem Chrome headless por renderização incompleta no Obscura
// (animações de entrada, métricas de fonte/baseline, cores SVG ou gradientes CSS).
const CHROME_FALLBACK_IDS = new Set([
  "monitoramento-valorant",
  "mutano_contas",
  "portal-vagas",
  "portfolio",
  "enviodeemail",
  "rotina",
  "mutano-pulse",
]);

const SITES = [
  { id: "monitoramento-valorant", url: "https://monitoramento-valorant.vercel.app" },
  { id: "livia-fortes", url: "https://livia-fortes.vercel.app" },
  { id: "mutano_contas", url: "https://mutanocontas.vercel.app" },
  { id: "portal-vagas", url: "https://portal-vagas-sand.vercel.app" },
  { id: "portfolio", url: "https://portifolio-joao-carlos.vercel.app" },
  { id: "analise-de-dados-futebol", url: "https://analisededadosfutebol.vercel.app" },
  { id: "enviodeemail", url: "https://enviodeemail.vercel.app" },
  { id: "rotina", url: "https://rotina-self.vercel.app" },
  { id: "mutano-pulse", url: "https://mutano-pulse.vercel.app" },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Porta livre indisponível")));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

function findChromeBinary() {
  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        ]
      : [
          "/usr/bin/google-chrome",
          "/usr/bin/chromium",
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function captureWithObscura(url, pngPath) {
  const result = spawnSync(
    "obscura",
    ["fetch", url, "--wait", "4", "-q", "-s", pngPath],
    { stdio: "inherit" },
  );
  return result.status === 0 && fs.existsSync(pngPath);
}

async function waitForPageTargetWsUrl(port, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find(
          (t) => t.type === "page" && typeof t.webSocketDebuggerUrl === "string",
        );
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // Chrome ainda iniciando
    }
    await sleep(150);
  }
  throw new Error(`Timeout aguardando CDP na porta ${port}`);
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();

    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (typeof msg.id === "number") {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) {
          entry.reject(new Error(msg.error.message || "CDP error"));
        } else {
          entry.resolve(msg.result);
        }
      } else if (typeof msg.method === "string") {
        const set = this.listeners.get(msg.method);
        if (set) {
          for (const fn of set) fn(msg.params);
        }
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method, timeoutMs) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        off();
        resolve(false);
      }, timeoutMs);
      const handler = () => {
        clearTimeout(timer);
        off();
        resolve(true);
      };
      const off = () => {
        const set = this.listeners.get(method);
        if (set) set.delete(handler);
      };
      if (!this.listeners.has(method)) {
        this.listeners.set(method, new Set());
      }
      this.listeners.get(method).add(handler);
    });
  }

  close() {
    for (const { reject } of this.pending.values()) {
      reject(new Error("CDP connection closed"));
    }
    this.pending.clear();
    this.ws.close();
  }
}

async function openCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return new CdpClient(ws);
}

async function captureWithChrome(chromePath, url, pngPath) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "vitrine-chrome-"));
  const port = await getFreePort();
  const child = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      `--window-size=${CAPTURE_WIDTH},${CAPTURE_HEIGHT}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let cdp = null;
  try {
    const wsUrl = await waitForPageTargetWsUrl(port);
    cdp = await openCdp(wsUrl);

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: CAPTURE_WIDTH,
      height: CAPTURE_HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const loadedPromise = cdp.waitForEvent("Page.loadEventFired", LOAD_TIMEOUT_MS);
    await cdp.send("Page.navigate", { url });
    await loadedPromise;

    // Aguarda carregamento de fontes + dois frames + espera em tempo real
    // para que animações de entrada CSS/JS terminem por completo.
    await cdp.send("Runtime.evaluate", {
      expression:
        "(async () => { if (document.fonts && document.fonts.ready) { await document.fonts.ready; } await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); })()",
      awaitPromise: true,
    });
    await sleep(REAL_TIME_SETTLE_MS);

    const { data } = await cdp.send("Page.captureScreenshot", {
      format: "png",
    });
    fs.writeFileSync(pngPath, Buffer.from(data, "base64"));
    return fs.existsSync(pngPath);
  } finally {
    if (cdp) {
      try {
        await cdp.send("Browser.close");
      } catch {
        // ignore if already closed
      }
      cdp.close();
    }
    if (!child.killed) {
      child.kill();
    }
    await sleep(500);
    try {
      fs.rmSync(profileDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
    } catch {
      // Melhor esforço no Windows se o processo demorar a liberar o perfil temporário
    }
  }
}

function compressToWebp(pngPath, webpPath) {
  const result = spawnSync(
    "ffmpeg",
    [
      "-y",
      "-v",
      "error",
      "-i",
      pngPath,
      "-vf",
      `scale=${TARGET_WIDTH}:${TARGET_HEIGHT}:flags=lanczos`,
      "-c:v",
      "libwebp",
      "-quality",
      "85",
      webpPath,
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) {
    throw new Error(`ffmpeg falhou ao converter ${pngPath}`);
  }
}

async function main() {
  const filterArgs = process.argv.slice(2);
  const targets =
    filterArgs.length > 0
      ? SITES.filter((site) => filterArgs.includes(site.id))
      : SITES;

  if (targets.length === 0) {
    console.error(`Sites não encontrados no manifesto: ${filterArgs.join(", ")}`);
    process.exit(1);
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vitrine-raw-"));
  const chromePath = findChromeBinary();

  try {
    for (const site of targets) {
      const pngPath = path.join(tempDir, `${site.id}.png`);
      const webpPath = path.join(OUTPUT_DIR, `${site.id}.webp`);
      const preferChrome = CHROME_FALLBACK_IDS.has(site.id);

      let captured = false;
      if (!preferChrome) {
        console.log(`[obscura] ${site.id} -> ${site.url}`);
        captured = captureWithObscura(site.url, pngPath);
      }

      if (!captured) {
        if (!chromePath) {
          throw new Error(
            `Chrome não encontrado para fallback em ${site.id}.`,
          );
        }
        console.log(`[chrome-cdp] ${site.id} -> ${site.url}`);
        captured = await captureWithChrome(chromePath, site.url, pngPath);
      }

      if (!captured) {
        throw new Error(`Falha ao capturar ${site.id} (${site.url})`);
      }

      compressToWebp(pngPath, webpPath);
      const sizeKb = (fs.statSync(webpPath).size / 1024).toFixed(1);
      console.log(`[ok] public/previews/${site.id}.webp (${sizeKb} KB)`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
