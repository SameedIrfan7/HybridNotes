import test from "node:test";
import assert from "node:assert/strict";
import { runAI } from "../src/ai.js";
import { readEvidence } from "../src/evidence.js";

test("Nano reuses a note session and discards it before generating for another note", async () => {
  const sessions = [];
  globalThis.LanguageModel = {
    availability: async () => "available",
    create: async () => {
      const inputs = [];
      const session = { inputs, prompt: async text => { inputs.push(text); return inputs.join("|"); },
        destroy() { this.closed = true; } };
      sessions.push(session);
      return session;
    }
  };
  try {
    const ask = (noteId, prompt) => runAI({ noteId, prompt, mode: "ONLY_ON_DEVICE" });
    await ask("biology", "mitochondria");
    assert.equal((await ask("biology", "ATP")).text, "mitochondria|ATP");
    assert.equal((await ask("history", "Rome")).text, "Rome");
    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].closed, true);
  } finally {
    delete globalThis.LanguageModel;
  }
});

test("answer evidence requires both the displayed claim and an exact note passage", () => {
  const source = "The mitochondrion produces ATP.";
  const claim = "Mitochondria supply ATP.";
  const citations = [{ claim, quote: source }, { claim, quote: "Invented passage." }, { claim: "Other answer", quote: source }];
  assert.deepEqual(readEvidence(claim + "\nEVIDENCE:" + JSON.stringify(citations), [source]),
    { text: claim, evidence: [{ claim, sourceQuote: source, sourceText: source }] });
});
