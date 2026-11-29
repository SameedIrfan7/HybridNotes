import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKUP_SCHEMA,
  BACKUP_VERSION,
  countBackupItems,
  validateBackupPayload,
} from "../src/backup.js";

test("validates current backups and reports chat, message, and card counts", () => {
  const backup = validateBackupPayload({
    schema: BACKUP_SCHEMA,
    version: BACKUP_VERSION,
    profile: {},
    stats: {},
    chats: [
      {
        id: "chat-1",
        messages: [
          { role: "user", text: "Question" },
          { role: "assistant", quizItems: [{}, {}] },
        ],
      },
    ],
  });

  assert.equal(backup.version, BACKUP_VERSION);
  assert.deepEqual(countBackupItems(backup.chats), {
    chats: 1,
    messages: 2,
    cards: 2,
  });
});

test("accepts existing unversioned HybridNotes backup files", () => {
  const backup = validateBackupPayload({
    chats: [{ id: "old-chat", content: "Legacy note" }],
  });

  assert.equal(backup.version, 0);
  assert.deepEqual(countBackupItems(backup.chats), {
    chats: 1,
    messages: 1,
    cards: 0,
  });
});

test("rejects malformed chats and unsupported backup versions", () => {
  assert.throws(
    () => validateBackupPayload({ schema: BACKUP_SCHEMA, version: 99, chats: [] }),
    /schema or version/
  );
  assert.throws(
    () => validateBackupPayload({ chats: [{ id: "bad", messages: "not-an-array" }] }),
    /must be an array/
  );
});
