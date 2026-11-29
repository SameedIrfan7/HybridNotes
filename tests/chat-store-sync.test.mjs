import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import {
  clearAll,
  deleteChat,
  listChats,
  primeChatSignatures,
  saveChats,
  syncChats,
} from "../src/chat-store.js";

const makeChat = (id, messageCount = 2) => ({
  id,
  title: `Chat ${id}`,
  draft: "",
  isPrivate: false,
  autoTitled: false,
  updatedAt: 1000,
  messages: Array.from({ length: messageCount }, (_, index) => ({
    id: `${id}-m${index}`,
    role: index % 2 ? "assistant" : "user",
    text: `message ${index} of ${id}`,
    createdAt: 1000 + index,
  })),
});

const clone = (value) => JSON.parse(JSON.stringify(value));

async function stored() {
  const chats = await listChats();
  return chats.map((chat) => ({ id: chat.id, draft: chat.draft, messages: chat.messages.map((m) => m.text) }));
}

test.beforeEach(async () => {
  await clearAll();
});

test("saving unchanged chats writes nothing", async () => {
  const chats = [makeChat("a"), makeChat("b")];
  await saveChats(clone(chats));
  const result = await syncChats(clone(chats));
  assert.deepEqual(result, { records: 0, messages: 0, removedMessages: 0, removedChats: 0 });
});

test("changing a draft writes only that chat's record", async () => {
  const chats = [makeChat("a"), makeChat("b")];
  await saveChats(clone(chats));
  const next = clone(chats);
  next[0].draft = "typing...";
  const result = await syncChats(next);
  assert.deepEqual(result, { records: 1, messages: 0, removedMessages: 0, removedChats: 0 });
  assert.equal((await stored()).find((chat) => chat.id === "a").draft, "typing...");
});

test("adding a message writes just that message", async () => {
  const chats = [makeChat("a"), makeChat("b")];
  await saveChats(clone(chats));
  const next = clone(chats);
  next[1].messages.push({ id: "b-new", role: "user", text: "brand new", createdAt: 5000 });
  next[1].updatedAt = 5000;
  const result = await syncChats(next);
  assert.equal(result.messages, 1);
  assert.equal(result.records, 1);
  assert.ok((await stored()).find((chat) => chat.id === "b").messages.includes("brand new"));
});

test("editing one message rewrites only that message", async () => {
  const chats = [makeChat("a", 4)];
  await saveChats(clone(chats));
  const next = clone(chats);
  next[0].messages[2].text = "edited";
  const result = await syncChats(next);
  assert.deepEqual(result, { records: 0, messages: 1, removedMessages: 0, removedChats: 0 });
});

test("removing a chat deletes it and all of its messages", async () => {
  const chats = [makeChat("a"), makeChat("b", 3)];
  await saveChats(clone(chats));
  const result = await syncChats(clone(chats).filter((chat) => chat.id !== "b"));
  assert.equal(result.removedChats, 1);
  const after = await stored();
  assert.deepEqual(after.map((chat) => chat.id), ["a"]);
  // No orphaned messages are left behind for the deleted chat.
  const all = await listChats();
  assert.equal(all.flatMap((chat) => chat.messages).filter((m) => m.chatId === "b").length, 0);
});

test("a new chat is written in full", async () => {
  await saveChats([makeChat("a")]);
  const result = await syncChats([makeChat("a"), makeChat("c", 3)]);
  assert.deepEqual(result, { records: 1, messages: 3, removedMessages: 0, removedChats: 0 });
  assert.equal((await stored()).length, 2);
});

test("after loading from the database, priming means nothing is rewritten", async () => {
  await saveChats([makeChat("a"), makeChat("b")]);
  primeChatSignatures(await listChats());
  const result = await syncChats(await listChats());
  assert.deepEqual(result, { records: 0, messages: 0, removedMessages: 0, removedChats: 0 });
});

test("deleteChat and clearAll keep tracking correct", async () => {
  await saveChats([makeChat("a"), makeChat("b")]);
  await deleteChat("b");
  const afterDelete = await syncChats([makeChat("a")]);
  assert.deepEqual(afterDelete, { records: 0, messages: 0, removedMessages: 0, removedChats: 0 });

  await clearAll();
  const afterClear = await syncChats([makeChat("a")]);
  assert.equal(afterClear.records, 1);
  assert.equal(afterClear.messages, 2);
});

test("the final database always matches the in-memory chats after a mix of changes", async () => {
  let chats = [makeChat("a", 3), makeChat("b", 2), makeChat("c", 1)];
  await saveChats(clone(chats));
  chats = clone(chats);
  chats[0].messages.push({ id: "a-x", role: "user", text: "x", createdAt: 9000 });
  chats[1].draft = "draft";
  chats = chats.filter((chat) => chat.id !== "c");
  chats.push(makeChat("d", 2));
  await syncChats(clone(chats));
  const expected = chats
    .map((chat) => ({ id: chat.id, draft: chat.draft, messages: chat.messages.map((m) => m.text) }))
    .sort((l, r) => l.id.localeCompare(r.id));
  const actual = (await stored()).sort((l, r) => l.id.localeCompare(r.id));
  assert.deepEqual(actual, expected);
});
