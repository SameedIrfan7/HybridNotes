import test from "node:test";
import assert from "node:assert/strict";
import { attachSources, recordConfidenceAnswer, planSession } from "../src/learning.js";
test("source passages must exist in original notes", () => {
  const source = "ATP synthase produces ATP using a proton gradient.";
  assert.equal(attachSources([{ sourceQuote: source }, { sourceQuote: "Invented material" }], source).length, 1);
});
test("confident mistakes are reviewed sooner and lucky guesses remain scheduled", () => {
  const wrong = { answerIndex: 1, confidence: "sure" };
  recordConfidenceAnswer(wrong, 0, 0);
  assert.equal(wrong.review.dueAt, 600000);
  const guess = { answerIndex: 1, confidence: "guessing" };
  recordConfidenceAnswer(guess, 1, 0);
  assert.equal(guess.review.dueAt, 86400000);
});
test("sessions prioritize due cards and fit the time budget", () => {
  const due = { item: { review: { dueAt: 1 } } };
  const fresh = { item: {} };
  assert.deepEqual(planSession([fresh, due], 2, 2), [due]);
});
