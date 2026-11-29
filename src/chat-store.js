const DB_NAME = "hybridnotes-chat-store";
const DB_VERSION = 1;
const CHATS_STORE = "chats";
const MESSAGES_STORE = "messages";
const HISTORY_LIMIT = 8;

let databasePromise;

function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error("IndexedDB is unavailable in this browser."));
  }
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(CHATS_STORE)) {
        database.createObjectStore(CHATS_STORE, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(MESSAGES_STORE)) {
        const messages = database.createObjectStore(MESSAGES_STORE, {
          keyPath: ["chatId", "id"],
        });
        messages.createIndex("chatId", "chatId", { unique: false });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        databasePromise = null;
      };
      resolve(database);
    };
    request.onerror = () => {
      databasePromise = null;
      reject(request.error || new Error("Could not open the chat database."));
    };
    request.onblocked = () => {
      databasePromise = null;
      reject(new Error("The chat database upgrade is blocked by another tab."));
    };
  });

  return databasePromise;
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error("Chat database transaction aborted."));
    transaction.onerror = () => reject(transaction.error || new Error("Chat database transaction failed."));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Chat database request failed."));
  });
}

function normalizeMessage(message, chatId, index) {
  return {
    ...message,
    id: message?.id || `${chatId}-message-${index}`,
    chatId,
    createdAt: message?.createdAt || Date.now(),
  };
}

function normalizeChat(chat) {
  const id = chat?.id || crypto.randomUUID();
  const messages = Array.isArray(chat?.messages)
    ? chat.messages.map((message, index) => normalizeMessage(message, id, index))
    : [];
  if (messages.length === 0 && typeof chat?.content === "string" && chat.content.trim()) {
    messages.push(
      normalizeMessage(
        {
          role: "user",
          taskLabel: "Study Note",
          text: chat.content.trim(),
          createdAt: chat.updatedAt || Date.now(),
        },
        id,
        0
      )
    );
  }

  return {
    id,
    title: chat?.title || "Untitled note",
    draft: typeof chat?.draft === "string" ? chat.draft : "",
    isPrivate: Boolean(chat?.isPrivate),
    autoTitled: typeof chat?.autoTitled === "boolean"
      ? chat.autoTitled
      : !chat?.title || chat.title === "Untitled note",
    updatedAt: chat?.updatedAt || Date.now(),
    messages,
  };
}

function toChatRecord(chat) {
  const { messages, ...record } = chat;
  return record;
}

function orderMessages(messages) {
  return messages.sort((left, right) => (left.createdAt || 0) - (right.createdAt || 0));
}

export async function saveChats(chats) {
  const database = await openDatabase();
  const transaction = database.transaction([CHATS_STORE, MESSAGES_STORE], "readwrite");
  const chatsStore = transaction.objectStore(CHATS_STORE);
  const messagesStore = transaction.objectStore(MESSAGES_STORE);
  chatsStore.clear();
  messagesStore.clear();

  for (const rawChat of chats) {
    const chat = normalizeChat(rawChat);
    chatsStore.put(toChatRecord(chat));
    for (const message of chat.messages) {
      messagesStore.put(message);
    }
  }

  await transactionDone(transaction);
  primeChatSignatures(chats);
}

// What the database is known to hold, so later saves can write only what changed.
let knownSignatures = new Map();

function signaturesFor(chat) {
  return {
    record: JSON.stringify(toChatRecord(chat)),
    messages: new Map(chat.messages.map((message) => [message.id, JSON.stringify(message)])),
  };
}

// Call once after loading chats from the database.
export function primeChatSignatures(chats) {
  knownSignatures = new Map();
  for (const rawChat of chats) {
    const chat = normalizeChat(rawChat);
    knownSignatures.set(chat.id, signaturesFor(chat));
  }
}

// Writes only the chats and messages that changed since the last save, and removes deleted ones.
export async function syncChats(chats) {
  const normalized = chats.map(normalizeChat);
  const nextIds = new Set(normalized.map((chat) => chat.id));
  const nextSignatures = new Map();
  const recordPuts = [];
  const messagePuts = [];
  const messageDeletes = [];
  const removedChatIds = [...knownSignatures.keys()].filter((id) => !nextIds.has(id));

  for (const chat of normalized) {
    const signature = signaturesFor(chat);
    nextSignatures.set(chat.id, signature);
    const known = knownSignatures.get(chat.id);
    if (!known || known.record !== signature.record) recordPuts.push(toChatRecord(chat));
    for (const message of chat.messages) {
      if (!known || known.messages.get(message.id) !== signature.messages.get(message.id)) {
        messagePuts.push(message);
      }
    }
    if (known) {
      for (const messageId of known.messages.keys()) {
        if (!signature.messages.has(messageId)) messageDeletes.push([chat.id, messageId]);
      }
    }
  }

  const result = {
    records: recordPuts.length,
    messages: messagePuts.length,
    removedMessages: messageDeletes.length,
    removedChats: removedChatIds.length,
  };
  if (!result.records && !result.messages && !result.removedMessages && !result.removedChats) {
    return result;
  }

  const database = await openDatabase();
  const transaction = database.transaction([CHATS_STORE, MESSAGES_STORE], "readwrite");
  const chatsStore = transaction.objectStore(CHATS_STORE);
  const messagesStore = transaction.objectStore(MESSAGES_STORE);
  for (const record of recordPuts) chatsStore.put(record);
  for (const message of messagePuts) messagesStore.put(message);
  for (const key of messageDeletes) messagesStore.delete(key);
  for (const chatId of removedChatIds) {
    chatsStore.delete(chatId);
    const keysRequest = messagesStore.index("chatId").getAllKeys(IDBKeyRange.only(chatId));
    keysRequest.onsuccess = () => {
      for (const key of keysRequest.result) messagesStore.delete(key);
    };
  }
  await transactionDone(transaction);
  knownSignatures = nextSignatures;
  return result;
}

export async function createChat(chat) {
  const normalized = normalizeChat(chat);
  const database = await openDatabase();
  const transaction = database.transaction([CHATS_STORE, MESSAGES_STORE], "readwrite");
  transaction.objectStore(CHATS_STORE).put(toChatRecord(normalized));
  const messagesStore = transaction.objectStore(MESSAGES_STORE);
  for (const message of normalized.messages) {
    messagesStore.put(message);
  }
  await transactionDone(transaction);
  knownSignatures.set(normalized.id, signaturesFor(normalized));
  return normalized;
}

export async function appendMessage(chatId, message) {
  const database = await openDatabase();
  const transaction = database.transaction([CHATS_STORE, MESSAGES_STORE], "readwrite");
  const chatsStore = transaction.objectStore(CHATS_STORE);
  const messagesStore = transaction.objectStore(MESSAGES_STORE);
  const chatRequest = chatsStore.get(chatId);

  chatRequest.onsuccess = () => {
    const chat = chatRequest.result;
    if (!chat) {
      transaction.abort();
      return;
    }
    const normalized = normalizeMessage(message, chatId, Date.now());
    messagesStore.put(normalized);
    chat.updatedAt = normalized.createdAt;
    chatsStore.put(chat);
  };

  await transactionDone(transaction);
}

export async function getChat(chatId) {
  const database = await openDatabase();
  const transaction = database.transaction([CHATS_STORE, MESSAGES_STORE], "readonly");
  const done = transactionDone(transaction);
  const chatRequest = transaction.objectStore(CHATS_STORE).get(chatId);
  const messagesRequest = transaction
    .objectStore(MESSAGES_STORE)
    .index("chatId")
    .getAll(IDBKeyRange.only(chatId));
  const [chat, messages] = await Promise.all([
    requestResult(chatRequest),
    requestResult(messagesRequest),
  ]);
  await done;
  return chat ? { ...chat, messages: orderMessages(messages) } : null;
}

export async function listChats() {
  const database = await openDatabase();
  const transaction = database.transaction([CHATS_STORE, MESSAGES_STORE], "readonly");
  const done = transactionDone(transaction);
  const chatsRequest = transaction.objectStore(CHATS_STORE).getAll();
  const messagesRequest = transaction.objectStore(MESSAGES_STORE).getAll();
  const [chats, messages] = await Promise.all([
    requestResult(chatsRequest),
    requestResult(messagesRequest),
  ]);
  await done;

  const messagesByChat = new Map();
  for (const message of messages) {
    const chatMessages = messagesByChat.get(message.chatId) || [];
    chatMessages.push(message);
    messagesByChat.set(message.chatId, chatMessages);
  }
  return chats
    .map((chat) => ({
      ...chat,
      messages: orderMessages(messagesByChat.get(chat.id) || []),
    }))
    .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
}

export async function deleteChat(chatId) {
  const database = await openDatabase();
  const transaction = database.transaction([CHATS_STORE, MESSAGES_STORE], "readwrite");
  transaction.objectStore(CHATS_STORE).delete(chatId);
  const messagesStore = transaction.objectStore(MESSAGES_STORE);
  const messageKeysRequest = messagesStore
    .index("chatId")
    .getAllKeys(IDBKeyRange.only(chatId));
  messageKeysRequest.onsuccess = () => {
    for (const key of messageKeysRequest.result) {
      messagesStore.delete(key);
    }
  };
  await transactionDone(transaction);
  knownSignatures.delete(chatId);
}

export async function clearAll() {
  const database = await openDatabase();
  const transaction = database.transaction([CHATS_STORE, MESSAGES_STORE], "readwrite");
  transaction.objectStore(CHATS_STORE).clear();
  transaction.objectStore(MESSAGES_STORE).clear();
  await transactionDone(transaction);
  knownSignatures = new Map();
}

export async function migrateLegacyChats(storageKey = "hybridnotes_notes") {
  const legacyValue = localStorage.getItem(storageKey);
  if (legacyValue === null) return false;

  const database = await openDatabase();
  const checkTransaction = database.transaction(CHATS_STORE, "readonly");
  const checkDone = transactionDone(checkTransaction);
  const existingChats = await requestResult(checkTransaction.objectStore(CHATS_STORE).getAll());
  await checkDone;
  if (existingChats.length > 0) {
    localStorage.removeItem(storageKey);
    return false;
  }

  const parsed = JSON.parse(legacyValue);
  if (!Array.isArray(parsed)) {
    throw new Error("Saved local chats are not in the expected format; migration was not completed.");
  }
  await saveChats(parsed);
  localStorage.removeItem(storageKey);
  return true;
}

export function trimHistoryToInputQuota(history, currentPrompt, inputQuota, systemPrompt = "") {
  const recent = (Array.isArray(history) ? history : [])
    .filter((message) => message && ["user", "assistant"].includes(message.role))
    .map((message) => ({
      role: message.role,
      content: String(message.content ?? message.text ?? ""),
    }))
    .filter((message) => message.content.trim().length > 0)
    .slice(-HISTORY_LIMIT);
  const quota = Number(inputQuota);
  if (!Number.isFinite(quota) || quota <= 0) return recent;

  let remaining = Math.max(
    0,
    Math.floor(quota) - String(currentPrompt || "").length - String(systemPrompt || "").length
  );
  const selected = [];

  for (let index = recent.length - 1; index >= 0 && remaining > 0; index -= 1) {
    const message = recent[index];
    const content = String(message.content ?? message.text ?? "");
    const roleCost = message.role.length + 8;
    const available = Math.max(0, remaining - roleCost);
    if (content.length <= available) {
      selected.unshift({ role: message.role, content });
      remaining -= content.length + roleCost;
      continue;
    }

    if (selected.length === 0 && available > 1) {
      selected.unshift({ role: message.role, content: `…${content.slice(-(available - 1))}` });
    }
    break;
  }

  return selected;
}
