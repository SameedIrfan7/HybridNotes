import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("hybridnotes_tour_done", "1");
  });
  await page.goto("/");
  await page.locator("#nav-workspace-btn").click();
});

test("image thumbnails open a local lightbox and close with Escape, X, or backdrop", async ({ page }) => {
  const imageDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/FCQAAAAASUVORK5CYII=";

  await page.evaluate(async (dataUrl) => {
    const store = await import("/src/chat-store.js");
    await store.clearAll();
    await store.createChat({
      id: "image-preview-chat",
      title: "Image preview",
      autoTitled: false,
      updatedAt: Date.now(),
      messages: [
        {
          id: "image-preview-message",
          role: "user",
          text: "Review this image",
          attachment: { name: "tiny.png", dataUrl },
          createdAt: Date.now(),
        },
      ],
    });
  }, imageDataUrl);
  await page.reload();
  await expect(page.locator(".workspace")).toBeVisible();

  const thumbnail = page.getByRole("button", { name: "Open image: tiny.png" });
  const dialog = page.getByRole("dialog", { name: "Image preview" });
  const dialogEl = page.locator("#image-preview-dialog");
  const previewImage = page.locator("#image-preview-image");
  const closeButton = page.getByRole("button", { name: "Close image" });

  await expect(thumbnail).toBeVisible();
  await expect(thumbnail).toHaveAttribute("title", "Open image: tiny.png");
  await expect(dialogEl).toHaveAttribute("aria-modal", "true");

  const normalTransition = await dialogEl.evaluate(
    (element) => getComputedStyle(element).transitionDuration
  );
  expect(normalTransition).toContain("0.15s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reducedTransition = await dialogEl.evaluate(
    (element) => getComputedStyle(element).transitionDuration
  );
  expect(["0s", "1e-05s"]).toContain(reducedTransition);
  await page.emulateMedia({ reducedMotion: "no-preference" });

  await thumbnail.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  const closeSize = await closeButton.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  expect(closeSize.width).toBeGreaterThanOrEqual(44);
  expect(closeSize.height).toBeGreaterThanOrEqual(44);
  await expect(closeButton).toBeFocused();
  await expect(previewImage).toHaveAttribute("src", imageDataUrl);
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("hidden");

  await previewImage.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(closeButton).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(closeButton).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(thumbnail).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");

  await thumbnail.click();
  await closeButton.click();
  await expect(dialog).not.toBeVisible();
  await expect(thumbnail).toBeFocused();

  await thumbnail.click();
  await page.mouse.click(10, 10);
  await expect(dialog).not.toBeVisible();
  await expect(thumbnail).toBeFocused();

  const composerThumbnail = page.locator("#attachment-preview-open");
  await page.evaluate((dataUrl) => {
    document.querySelector("#attachment-preview").hidden = false;
    document.querySelector("#attachment-preview-open").hidden = false;
    document.querySelector("#attachment-thumb").src = dataUrl;
  }, imageDataUrl);
  await composerThumbnail.click();
  await expect(dialog).toBeVisible();
  await expect(previewImage).toHaveAttribute("src", imageDataUrl);
  await closeButton.click();
  await expect(dialog).not.toBeVisible();
  await expect(composerThumbnail).toBeFocused();
});