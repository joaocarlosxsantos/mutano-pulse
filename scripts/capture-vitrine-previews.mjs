import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const OUTPUT_DIR = path.resolve(import.meta.dirname, "../public/previews");
const TARGET_WIDTH = 960;
const TARGET_HEIGHT = 540;
const CAPTURE_WIDTH = 1280;
const CAPTURE_HEIGHT = 720;

// Sites que exigem Chrome headless por renderização incompleta no Obscura
// (ex.: animações de entrada ou gradientes/temas CSS específicos).
const CHROME_FALLBACK_IDS = new Set(["portfolio", "enviodeemail"]);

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

function captureWithChrome(chromePath, url, pngPath) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "vitrine-chrome-"));
  try {
    const result = spawnSync(
      chromePath,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--hide-scrollbars",
        `--window-size=${CAPTURE_WIDTH},${CAPTURE_HEIGHT}`,
        "--virtual-time-budget=10000",
        `--user-data-dir=${profileDir}`,
        `--screenshot=${pngPath}`,
        url,
      ],
      { stdio: "inherit" },
    );
    return result.status === 0 && fs.existsSync(pngPath);
  } finally {
    fs.rmSync(profileDir, { recursive: true, force: true });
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
      "82",
      webpPath,
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) {
    throw new Error(`ffmpeg falhou ao converter ${pngPath}`);
  }
}

function main() {
  const filterArg = process.argv[2];
  const targets = filterArg
    ? SITES.filter((site) => site.id === filterArg)
    : SITES;

  if (targets.length === 0) {
    console.error(`Site não encontrado no manifesto: ${filterArg}`);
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
        console.log(`[chrome-headless] ${site.id} -> ${site.url}`);
        captured = captureWithChrome(chromePath, site.url, pngPath);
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

main();
