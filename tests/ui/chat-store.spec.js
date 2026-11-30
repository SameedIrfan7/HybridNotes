import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("hybridnotes_tour_done", "1");
  });
  await page.goto("/");
  await page.locator("#nav-workspace-btn").click();
});

test("chat store saves, loads, lists, and deletes chats and messages", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const store = await import("/src/chat-store.js");
    await store.clearAll();
    await store.createChat({
      id: "store-test-chat",
      title: "Test chat",
      draft: "draft",
      isPrivate: true,
      updatedAt: 1,
      messages: [{ id: "first", role: "user", text: "Hello", createdAt: 1 }],
    });
    await store.appendMessage("store-test-chat", {
      id: "second",
      role: "assistant",
      text: "Hi",
      createdAt: 2,
    });

    const loaded = await store.getChat("store-test-chat");
    const listed = await store.listChats();
    await store.deleteChat("store-test-chat");
    const afterDelete = await store.getChat("store-test-chat");
    await store.clearAll();

    return {
      loadedTitle: loaded.title,
      loadedDraft: loaded.draft,
      loadedPrivate: loaded.isPrivate,
      loadedMessages: loaded.messages.map((message) => message.text),
      listedIds: listed.map((chat) => chat.id),
      afterDelete,
    };
  });

  expect(result).toEqual({
    loadedTitle: "Test chat",
    loadedDraft: "draft",
    loadedPrivate: true,
    loadedMessages: ["Hello", "Hi"],
    listedIds: ["store-test-chat"],
    afterDelete: null,
  });
});

test("migrates existing localStorage chats into IndexedDB once", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const store = await import("/src/chat-store.js");
    await store.clearAll();
    localStorage.setItem(
      "hybridnotes_notes",
      JSON.stringify([
        {
          id: "legacy-chat",
          title: "Legacy",
          messages: [
            {
              id: "legacy-image-message",
              role: "user",
              text: "Old note body",
              attachment: {
                name: "legacy.png",
                dataUrl: "data:image/png;base64,AA==",
              },
            },
          ],
          updatedAt: 7,
        },
      ])
    );
    const migrated = await store.migrateLegacyChats();
    const chats = await store.listChats();
    const legacyValue = localStorage.getItem("hybridnotes_notes");
    await store.clearAll();
    return { migrated, chats, legacyValue };
  });

  expect(result.migrated).toBe(true);
  expect(result.legacyValue).toBeNull();
  expect(result.chats).toHaveLength(1);
  expect(result.chats[0].id).toBe("legacy-chat");
  expect(result.chats[0].messages[0].text).toBe("Old note body");
  expect(result.chats[0].messages[0].attachment).toEqual({
    name: "legacy.png",
    dataUrl: "data:image/png;base64,AA==",
  });
});

test("titles chats from the first user prompt using its first 40 characters", async ({ page }) => {
  await page.locator("#model-menu-btn").click();
  await page.locator("#private-toggle").check();
  await page.locator("#task-menu-btn").click();
  await page.locator('.action-btn[data-task="deep-analyze"]').click();

  const prompt = "This is the first user prompt and it exceeds forty characters.";
  await page.locator("#note-content").fill(prompt);
  await page.locator("#note-content").press("Enter");

  await expect(page.locator("#note-title")).toHaveValue(prompt.slice(0, 40));
});

test("removes zero-message chats when the user leaves them", async ({ page }) => {
  await page.locator("#new-note-btn").click();
  await expect(page.locator("#note-list .note-item")).toHaveCount(1);
  await page.locator("#sidebar-home-btn").click();

  await expect.poll(async () => page.evaluate(async () => {
    const store = await import("/src/chat-store.js");
    return (await store.listChats()).filter((chat) => chat.messages.length === 0).length;
  })).toBe(0);

  await page.locator("#nav-workspace-btn").click();
  await expect(page.locator("#note-list .note-item")).toHaveCount(1);
});

test("AI replies are plain column text and user prompts use a neutral surface", async ({ page }) => {
  await page.evaluate(async () => {
    const store = await import("/src/chat-store.js");
    await store.clearAll();
    await store.createChat({
      id: "message-style-chat",
      title: "Message style",
      autoTitled: false,
      updatedAt: Date.now(),
      messages: [
        { id: "user-message", role: "user", taskLabel: "Summarize", text: "My study prompt" },
        { id: "assistant-message", role: "assistant", badgeText: "On-device", text: "A plain study response." },
      ],
    });
  });
  await page.reload();
  await expect(page.locator(".workspace")).toBeVisible();

  const styles = await page.evaluate(() => {
    const user = document.querySelector(".chat-msg-user");
    const assistant = document.querySelector(".chat-msg-ai");
    const userStyle = getComputedStyle(user);
    const assistantStyle = getComputedStyle(assistant);
    return {
      userBorder: userStyle.borderWidth,
      userAlignment: userStyle.alignSelf,
      assistantBorder: assistantStyle.borderWidth,
      assistantPadding: assistantStyle.padding,
      threadWidth: Math.round(document.querySelector(".chat-thread").getBoundingClientRect().width),
    };
  });
  expect(styles.userBorder).toBe("0px");
  expect(styles.userAlignment).toMatch(/^(flex-end|flow-end)$/);
  expect(styles.assistantBorder).toBe("0px");
  expect(styles.assistantPadding).toBe("0px");
  expect(styles.threadWidth).toBeLessThanOrEqual(720);

  await page.locator(".chat-msg-ai").hover();
  await expect(page.locator(".chat-msg-ai .msg-hover-actions")).toHaveCSS("opacity", "1");
});
