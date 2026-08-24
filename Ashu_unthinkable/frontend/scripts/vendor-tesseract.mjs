/**
 * Copies the tesseract.js runtime out of node_modules into public/tesseract/
 * so the app has no third-party runtime dependency, and makes sure the English
 * traineddata is on disk.
 *
 * The core files and worker are re-copied on every run (they track the
 * installed package version). The language pack is downloaded at most once and
 * is committed, so a build never depends on the remote host being up.
 *
 * Plain Node, no dependencies. Runs as `prebuild` and `predev`.
 */

import { createRequire } from "node:module";
import { cp, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

const PUBLIC_DIR = join(root, "public", "tesseract");
const CORE_DIR = join(PUBLIC_DIR, "core");
const LANG_DIR = join(PUBLIC_DIR, "lang");
const LANG_FILE = join(LANG_DIR, "eng.traineddata.gz");
// `_fast` (integer-quantized LSTM), not standard or `_best`: 2 MB instead of
// 11 MB and roughly twice as fast to run. The user's first OCR downloads this
// over their own connection, and the summarizer downstream tolerates the small
// accuracy cost on document text.
const LANG_URL =
  "https://tessdata.projectnaptha.com/4.0.0_fast/eng.traineddata.gz";

function packageDir(specifier) {
  return dirname(require.resolve(`${specifier}/package.json`));
}

async function copyWorker() {
  const source = join(packageDir("tesseract.js"), "dist", "worker.min.js");
  if (!existsSync(source)) {
    throw new Error(`Missing tesseract.js worker at ${source}`);
  }
  await mkdir(PUBLIC_DIR, { recursive: true });
  await cp(source, join(PUBLIC_DIR, "worker.min.js"));
  console.log("  worker.min.js");
}

/**
 * The worker only ever requests the self-contained `*.wasm.js` cores, so the
 * sidecar `.wasm` / `.js` pairs in the package are dead weight. It picks one of
 * six at runtime by SIMD support and OEM, but this app pins OEM 1 (LSTM only),
 * which makes the three non-LSTM cores unreachable. Copying the three LSTM
 * variants covers every SIMD path and keeps the deployed output near 12 MB
 * rather than 44 MB.
 */
async function copyCore() {
  const source = packageDir("tesseract.js-core");
  await mkdir(CORE_DIR, { recursive: true });

  const entries = await readdir(source, { withFileTypes: true });
  const cores = entries.filter(
    (entry) => entry.isFile() && entry.name.endsWith("-lstm.wasm.js"),
  );
  if (cores.length === 0) {
    throw new Error(`No *-lstm.wasm.js cores found in ${source}`);
  }

  let bytes = 0;
  for (const entry of cores) {
    const from = join(source, entry.name);
    await cp(from, join(CORE_DIR, entry.name));
    bytes += (await stat(from)).size;
  }
  console.log(
    `  core/ (${cores.length} cores, ${(bytes / 1024 / 1024).toFixed(1)} MB)`,
  );
}

async function ensureLanguage() {
  await mkdir(LANG_DIR, { recursive: true });

  if (existsSync(LANG_FILE)) {
    const { size } = await stat(LANG_FILE);
    if (size > 0) {
      console.log(`  lang/eng.traineddata.gz (already present, ${size} bytes)`);
      return;
    }
  }

  console.log(`  downloading ${LANG_URL}`);
  const response = await fetch(LANG_URL);
  if (!response.ok) {
    throw new Error(
      `Could not download eng.traineddata.gz (HTTP ${response.status}). ` +
        `Download it manually to ${LANG_FILE}.`,
    );
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0) {
    throw new Error("Downloaded eng.traineddata.gz was empty.");
  }
  await writeFile(LANG_FILE, bytes);
  console.log(`  lang/eng.traineddata.gz (downloaded, ${bytes.length} bytes)`);
}

console.log("Vendoring tesseract runtime into public/tesseract/");
await copyWorker();
await copyCore();
await ensureLanguage();
console.log("Done.");
