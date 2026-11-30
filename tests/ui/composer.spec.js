import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("hybridnotes_tour_done", "1");
  });
  await page.goto("/");
  await page.locator("#nav-workspace-btn").click();
});

test("add menu groups attachments and capture while rename/delete controls stay removed", async ({ page }) => {
  await expect(page.locator("#camera-capture-input")).toHaveAttribute("accept", "image/*");
  await expect(page.locator("#camera-capture-input")).toHaveAttribute("capture", "environment");
  await expect(page.locator("#rename-note-btn")).toHaveCount(0);
  await expect(page.locator("#delete-note-btn")).toHaveCount(0);
  await expect(page.locator(".note-row-btn")).toHaveCount(0);

  await page.locator("#add-menu-btn").click();
  await expect(page.locator("#add-menu-btn")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("menuitem", { name: "Attach a file or photo" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Take a photo" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Record a voice note" })).toBeVisible();
  await expect(page.locator("#char-count")).toHaveCount(0);
});

test("composer uses a centered surface, grows to six lines, and enables Send for drafts", async ({ page }) => {
  const styles = await page.evaluate(() => {
    const wrap = getComputedStyle(document.querySelector("#editor-wrap"));
    const input = getComputedStyle(document.querySelector("#note-content"));
    const dock = document.querySelector(".composer-dock").getBoundingClientRect();
    const send = document.querySelector("#run-ai-btn");
    return {
      wrapBorderWidth: wrap.borderWidth,
      wrapBorderRadius: wrap.borderRadius,
      wrapPadding: wrap.padding,
      wrapShadow: wrap.boxShadow,
      inputBackground: input.backgroundColor,
      inputMaxHeight: input.maxHeight,
      dockWidth: dock.width,
      sendDisabled: send.disabled,
      hintText: document.querySelector(".composer-hint").textContent,
    };
  });

  expect(styles.wrapBorderWidth).toBe("1px");
  expect(styles.wrapBorderRadius).toBe("14px");
  expect(styles.wrapPadding).toBe("12px 16px");
  expect(styles.wrapShadow).toContain("4px 16px");
  expect(styles.inputBackground).toBe("rgba(0, 0, 0, 0)");
  expect(Number.parseFloat(styles.inputMaxHeight)).toBeLessThanOrEqual(150);
  expect(styles.dockWidth).toBeLessThanOrEqual(720);
  expect(styles.sendDisabled).toBe(true);
  expect(styles.hintText).toBe("Enter to send, Shift+Enter for new line");

  const editor = page.locator("#note-content");
  const send = page.locator("#run-ai-btn");
  const wrap = page.locator("#editor-wrap");
  const expectedColors = await page.evaluate(() => {
    const probe = document.createElement("span");
    document.body.appendChild(probe);
    const workspace = document.querySelector(".workspace");
    const color = (token) => {
      probe.style.backgroundColor = getComputedStyle(workspace).getPropertyValue(token);
      return getComputedStyle(probe).backgroundColor;
    };
    const colors = { accent: color("--study-coral"), disabled: color("--red") };
    probe.remove();
    return colors;
  });
  const borderBeforeFocus = await wrap.evaluate((el) => getComputedStyle(el).borderColor);
  await editor.focus();
  await expect(wrap).toHaveCSS("border-color", "rgb(184, 171, 164)");
  const focused = await wrap.evaluate((el) => {
  const style = getComputedStyle(el);
  return { border: style.borderColor, shadow: style.boxShadow, transition: style.transitionProperty };
});
  expect(focused.border).not.toBe(borderBeforeFocus);
  expect(focused.shadow).toBe(styles.wrapShadow);
  expect(focused.transition).toContain("border-color");

  await editor.fill("A draft");
  await expect(send).toBeEnabled();
  await expect.poll(() => send.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(expectedColors.accent);
  const draftHeight = await editor.evaluate((el) => el.getBoundingClientRect().height);
  await editor.fill(Array.from({ length: 12 }, (_, index) => `Line ${index + 1}`).join("\n"));
  const capped = await editor.evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    maxHeight: Number.parseFloat(getComputedStyle(el).maxHeight),
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(capped.height).toBeGreaterThan(draftHeight);
  expect(capped.height).toBeLessThanOrEqual(capped.maxHeight);
  expect(capped.scrollHeight).toBeGreaterThan(capped.clientHeight);

  await editor.fill("");
  await expect(send).toBeDisabled();
  await expect.poll(() => send.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(expectedColors.disabled);
});

test("composer icon buttons have accessible tooltips and the keyboard hint hides on mobile", async ({ page }) => {
  const icons = await page.locator(".composer-dock button:has(svg)").evaluateAll((buttons) =>
    buttons.map((button) => {
      const svg = button.querySelector("svg");
      return {
        label: button.getAttribute("aria-label"),
        title: button.getAttribute("title"),
        width: Number.parseFloat(getComputedStyle(svg).width),
        height: Number.parseFloat(getComputedStyle(svg).height),
      };
    })
  );
  const missingLabels = icons.filter((icon) => !icon.label || !icon.title);
  expect(missingLabels).toEqual([]);
  expect(icons.every((icon) => icon.width === 18 && icon.height === 18)).toBe(true);

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator(".composer-hint")).toBeHidden();
});

test("voice note transcription is inserted into the current draft", async ({ page }) => {
  await page.addInitScript(() => {
    class MockSpeechRecognition {
      start() {
        const makeResult = (transcript, isFinal) => {
          const result = [{ transcript }];
          result.isFinal = isFinal;
          return result;
        };
        this.onresult?.({
          resultIndex: 0,
          results: [makeResult("Remember", false)],
        });
        setTimeout(() => {
          this.onresult?.({
            resultIndex: 0,
            results: [makeResult("Remember photosynthesis", true)],
          });
        }, 250);
      }

      stop() {
        this.onend?.();
      }
    }
    window.SpeechRecognition = MockSpeechRecognition;
  });
  await page.reload();
  await expect(page.locator(".workspace")).toBeVisible();
  await page.locator("#note-content").fill("Biology lecture");
  await page.locator("#add-menu-btn").click();
  await page.locator("#voice-note-btn").click();

  await expect(page.locator("#note-content")).toHaveValue("Biology lecture\n\nRemember");
  await expect(page.locator("#note-content")).toHaveValue(
    "Biology lecture\n\nRemember photosynthesis"
  );
  await expect(page.locator("#voice-note-status")).toContainText(
    "Browser dictation may send audio to an online service."
  );
  await page.locator("#voice-note-btn").click();
  await expect(page.locator("#voice-note-status")).toHaveText("Voice note added to your draft.");
});

test("Enter sends while Shift+Enter inserts a newline", async ({ page }) => {
  const editor = page.locator("#note-content");
  await editor.fill("Draft line");
  await editor.press("Shift+Enter");
  await expect(editor).toHaveValue("Draft line\n");

  await editor.fill("Send this prompt");
  await editor.press("Control+Enter");
  await expect(editor).toHaveValue("Send this prompt");
  await expect(page.locator(".chat-msg-user")).toHaveCount(0);

  await editor.press("Enter");
  await expect(page.locator(".chat-msg-user").first()).toContainText("Send this prompt");
});
