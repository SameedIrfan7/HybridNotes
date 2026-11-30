const OCR_BASE = typeof document !== "undefined"
  ? new URL("./ocr", document.baseURI).href.replace(/\/$/, "")
  : "/ocr";

// Checks that the self-hosted OCR files are really being served. A missing file on a
// single-page-app server comes back as the HTML home page, which breaks OCR with a confusing error.
export async function checkOcrAssets(lang = "eng", fetchImpl = globalThis.fetch) {
  for (const file of ["worker.min.js", `${lang}.traineddata`]) {
    let response;
    try {
      response = await fetchImpl(`${OCR_BASE}/${file}`, { method: "HEAD", cache: "no-store" });
    } catch {
      // Offline or blocked: skip the check and let the OCR engine try its cached copies.
      return;
    }
    const type = response.headers.get("content-type") || "";
    if (!response.ok || type.includes("text/html")) {
      throw new Error(
        `Local OCR isn't set up: ${OCR_BASE}/${file} is missing. ` +
          `Run "node scripts/setup-ocr.mjs" and restart the dev server.`
      );
    }
  }
}

export function createTesseractEngine() {
  return {
    async extractText(image, options = {}) {
      const lang = options.lang || "eng";
      await checkOcrAssets(lang);
      options.onProgress?.(3);

      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker(lang, 1, {
        workerPath: `${OCR_BASE}/worker.min.js`,
        corePath: OCR_BASE,
        langPath: OCR_BASE,
        gzip: false,
        logger: (message) => {
          if (message?.status === "recognizing text" && Number.isFinite(message.progress)) {
            options.onProgress?.(Math.round(10 + message.progress * 90));
          }
        },
      });
      try {
        options.onProgress?.(10);
        const result = await worker.recognize(image);
        options.onProgress?.(100);
        const data = result.data || {};
        const lines = (data.lines || []).map((line) => ({
          text: line.text || "",
          confidence: line.confidence,
        }));
        return { text: data.text || "", lines, confidence: data.confidence };
      } finally {
        await worker.terminate();
      }
    },
  };
}

export async function extractText(image, options = {}, engine = createTesseractEngine()) {
  return engine.extractText(image, options);
}
