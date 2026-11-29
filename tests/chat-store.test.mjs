import test from "node:test";
import assert from "node:assert/strict";
import { trimHistoryToInputQuota } from "../src/chat-store.js";

test("history trimming keeps the newest messages and accounts for the current prompt", () => {
  const history = Array.from({ length: 10 }, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    text: `message-${index}`,
  }));

  const trimmed = trimHistoryToInputQuota(history, "current prompt", 120, "system");

  assert.ok(trimmed.length <= 8);
  assert.equal(trimmed.at(-1).content, "message-9");
  assert.ok(trimmed.every((message) => message.content.length < 20));
});

test("history trimming clips an oversized newest message before dropping it", () => {
  const history = [{ role: "assistant", text: "x".repeat(100) }];

  const [trimmed] = trimHistoryToInputQuota(history, "current", 40, "");

  assert.equal(trimmed.role, "assistant");
  assert.ok(trimmed.content.startsWith("…"));
  assert.ok(trimmed.content.length <= 21);
});
