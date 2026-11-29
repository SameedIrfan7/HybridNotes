export const BACKUP_SCHEMA = "hybridnotes-backup";
export const BACKUP_VERSION = 1;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validateBackupPayload(payload) {
  if (!isRecord(payload)) {
    throw new Error("The selected file must contain a HybridNotes backup object.");
  }

  const hasSchema = Object.hasOwn(payload, "schema");
  const hasVersion = Object.hasOwn(payload, "version");
  let version;
  if (!hasSchema && !hasVersion) {
    version = 0;
  } else if (payload.schema === BACKUP_SCHEMA && payload.version === BACKUP_VERSION) {
    version = BACKUP_VERSION;
  } else {
    throw new Error("This backup schema or version is not supported.");
  }

  if (!Array.isArray(payload.chats)) {
    throw new Error("The backup must contain a chats array.");
  }
  for (const [chatIndex, chat] of payload.chats.entries()) {
    if (!isRecord(chat)) {
      throw new Error(`Chat ${chatIndex + 1} is not a valid object.`);
    }
    if (version === BACKUP_VERSION && typeof chat.id !== "string") {
      throw new Error(`Chat ${chatIndex + 1} is missing its ID.`);
    }
    if (chat.messages !== undefined && !Array.isArray(chat.messages)) {
      throw new Error(`Messages for chat ${chatIndex + 1} must be an array.`);
    }
    for (const [messageIndex, message] of (chat.messages || []).entries()) {
      if (!isRecord(message)) {
        throw new Error(`Message ${messageIndex + 1} in chat ${chatIndex + 1} is invalid.`);
      }
      if (message.role !== undefined && !["user", "assistant"].includes(message.role)) {
        throw new Error(`Message ${messageIndex + 1} in chat ${chatIndex + 1} has an invalid role.`);
      }
      if (message.text !== undefined && typeof message.text !== "string") {
        throw new Error(`Message ${messageIndex + 1} in chat ${chatIndex + 1} has invalid text.`);
      }
    }
  }

  if (version === BACKUP_VERSION && (!isRecord(payload.profile) || !isRecord(payload.stats))) {
    throw new Error("The backup is missing its profile or usage statistics.");
  }

  return {
    schema: version === BACKUP_VERSION ? BACKUP_SCHEMA : null,
    version,
    exportedAt: typeof payload.exportedAt === "string" ? payload.exportedAt : null,
    profile: isRecord(payload.profile) ? payload.profile : null,
    stats: isRecord(payload.stats) ? payload.stats : null,
    chats: payload.chats,
  };
}

export function countBackupItems(chats) {
  return chats.reduce(
    (counts, chat) => {
      const messages = Array.isArray(chat.messages) ? chat.messages : [];
      counts.chats += 1;
      counts.messages += messages.length || (typeof chat.content === "string" && chat.content.trim() ? 1 : 0);
      counts.cards += messages.reduce(
        (sum, message) => sum + (Array.isArray(message.quizItems) ? message.quizItems.length : 0),
        0
      );
      return counts;
    },
    { chats: 0, messages: 0, cards: 0 }
  );
}
