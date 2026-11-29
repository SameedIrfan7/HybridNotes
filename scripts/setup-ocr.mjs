// One-time setup for local (on-device) OCR.
// Usage, from your project folder:   node scripts/setup-ocr.mjs
//
// It copies the OCR engine and the English language data from node_modules into public/ocr,
// so the app can load them from your own site (nothing is fetched from a CDN).
// Needs:  npm install tesseract.js   and   npm install --save-dev @tesseract.js-data/eng
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const root = process.cwd();
const outDir = path.join(root, "public", "ocr");
const modules = path.join(root, "node_modules");
fs.mkdirSync(outDir, { recursive: true });

const problems = [];

function copy(from, toName) {
  if (!fs.existsSync(from)) {
    problems.push(`Missing ${path.relative(root, from)}`);
    return;
  }
  fs.copyFileSync(from, path.join(outDir, toName));
  console.log(`copied  ${toName}`);
}

// 1. The worker script.
copy(path.join(modules, "tesseract.js", "dist", "worker.min.js"), "worker.min.js");

// 2. The engine. Only the "lstm" builds are needed (the app uses the LSTM engine).
const coreDir = path.join(modules, "tesseract.js-core");
if (fs.existsSync(coreDir)) {
  const coreFiles = fs.readdirSync(coreDir).filter((name) => /lstm\.wasm\.js$/.test(name));
  if (coreFiles.length === 0) problems.push("No tesseract-core *lstm.wasm.js files found in tesseract.js-core");
  for (const name of coreFiles) copy(path.join(coreDir, name), name);
} else {
  problems.push("Missing node_modules/tesseract.js-core (run: npm install tesseract.js)");
}

// 3. English language data, stored uncompressed so servers cannot double-decompress it.
const gz = path.join(modules, "@tesseract.js-data", "eng", "4.0.0_best_int", "eng.traineddata.gz");
if (fs.existsSync(gz)) {
  fs.writeFileSync(path.join(outDir, "eng.traineddata"), zlib.gunzipSync(fs.readFileSync(gz)));
  console.log("wrote   eng.traineddata");
} else {
  problems.push("Missing @tesseract.js-data/eng (run: npm install --save-dev @tesseract.js-data/eng)");
}

if (problems.length) {
  console.error("\nOCR setup is incomplete:\n  - " + problems.join("\n  - "));
  process.exit(1);
}
console.log(`\nDone. OCR files are in ${path.relative(root, outDir)}. Restart the dev server.`);
