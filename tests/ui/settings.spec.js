import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("hybridnotes_tour_done", "1");
  });
  await page.goto("/");
});

async function openWorkspace(page) {
  await page.locator("#nav-workspace-btn").click();
  await expect(page.locator(".workspace")).toBeVisible();
}

test("Routing Stats details opens the Usage settings tab", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#sidebar-stats-btn").click();

  await expect(page.locator("#settings-view")).toBeVisible();
  await expect(page.locator("#settings-tab-usage")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#settings-panel-usage")).toBeVisible();
  await expect(page.locator("#usage-metrics")).toBeVisible();
  await page.locator("#usage-details").locator("summary").click();
  await expect(page.getByText(/Estimated cloud calls avoided/)).toBeVisible();
});

test("settings tabs reveal their matching panels and clarify the storage estimate", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#sidebar-profile-btn").click();

  for (const tab of ["profile", "usage", "storage", "data"]) {
    await page.locator(`#settings-tab-${tab}`).click();
    await expect(page.locator(`#settings-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(`#settings-panel-${tab}`)).toBeVisible();
    await expect(page.locator(".settings-panel:not([hidden])")).toHaveCount(1);
  }

  await page.locator("#settings-tab-storage").click();
  await page.locator("#settings-tab-storage").click();
  await expect(page.locator("#profile-quota-summary")).toContainText("Browser storage for this site:");
});

test("Usage hides metrics when telemetry is off and shows recent runs otherwise", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#sidebar-profile-btn").click();
  await page.locator("#settings-tab-usage").click();

  await expect(page.locator("#usage-recent-runs")).toBeVisible();
  await expect(page.locator("#usage-recent-runs-body")).toContainText("No runs recorded yet.");

  await page.locator("#settings-tab-profile").click();
  await page.locator("#profile-routing-telemetry").uncheck();
  await page.locator("#settings-tab-usage").click();

  await expect(page.locator("#usage-metrics")).toBeHidden();
  await expect(page.locator("#usage-empty-state")).toContainText("Routing telemetry is off");
});

test("Clear stats asks for confirmation", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#sidebar-profile-btn").click();
  await page.locator("#settings-tab-usage").click();

  const confirmMessage = new Promise((resolve) => {
    page.once("dialog", async (dialog) => {
      resolve({ type: dialog.type(), message: dialog.message() });
      await dialog.dismiss();
    });
  });
  await page.locator("#reset-stats-btn").click();
  await expect(confirmMessage).resolves.toEqual({
    type: "confirm",
    message: "Clear all routing statistics and recent runs stored on this device?",
  });
});

test("Import validates files and previews backup counts before applying", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#sidebar-profile-btn").click();
  await page.locator("#settings-tab-data").click();

  await page.locator("#profile-import-input").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from("{ invalid json"),
  });
  await expect(page.locator("#backup-import-dialog")).toBeVisible();
  await expect(page.locator("#backup-import-error")).toBeVisible();
  await page.locator("#backup-import-close-btn").click();

  await page.locator("#profile-import-input").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        schema: "hybridnotes-backup",
        version: 1,
        profile: {},
        stats: {},
        chats: [{
          id: "preview-chat",
          messages: [
            { role: "user", text: "Question" },
            { role: "assistant", quizItems: [{ question: "Q", answer: "A" }] },
          ],
        }],
      })
    ),
  });
  await expect(page.locator("#backup-import-preview")).toContainText("1 chat, 2 messages, and 1 study card");
  await expect(page.locator("#backup-import-merge-btn")).toBeVisible();
  await expect(page.locator("#backup-import-replace-btn")).toBeVisible();
  await page.locator("#backup-import-close-btn").click();
});

test("Replace restores chats, profile, and usage statistics", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#sidebar-profile-btn").click();
  await page.locator("#settings-tab-data").click();
  await page.locator("#profile-import-input").setInputFiles({
    name: "restore.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      schema: "hybridnotes-backup",
      version: 1,
      profile: { name: "Restored student", focus: "Biology", routingTelemetry: true },
      stats: {
        onDeviceCount: 1,
        cloudCount: 0,
        onDeviceDurationsMs: [500],
        cloudDurationsMs: [],
        recentRuns: [],
      },
      chats: [{
        id: "restored-chat",
        title: "Imported biology notes",
        autoTitled: false,
        messages: [{ id: "restored-message", role: "user", text: "Cell structure" }],
      }],
    })),
  });

  await page.locator("#backup-import-replace-btn").click();
  await expect(page.locator("#backup-import-dialog")).toBeHidden();
  await expect(page.locator("#note-list .note-item-title")).toHaveText("Imported biology notes");
  await expect(page.locator("#sidebar-profile-name")).toHaveText("Restored student");

  await page.locator("#settings-tab-usage").click();
  await expect(page.locator("#modal-ondevice-pct")).toHaveText("100%");
  await expect(page.locator("#usage-ondevice-median")).toHaveText("0.5s");
});

test("Delete all local data requires an explicit confirmation", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#sidebar-profile-btn").click();
  await page.locator("#settings-tab-data").click();
  await page.locator("#profile-clear-btn").click();

  const dialog = page.locator("#profile-clear-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("All saved chats, drafts, and message history");
  await expect(dialog).toContainText("Profile settings and local routing statistics");
  await expect(dialog.locator("#profile-clear-export-btn")).toBeVisible();
  await dialog.locator("#profile-clear-cancel-btn").click();
  await expect(dialog).toBeHidden();
});

test("Back to workspace returns from settings to the editor", async ({ page }) => {
  await openWorkspace(page);
  await page.locator("#sidebar-profile-btn").click();
  await page.locator("#settings-back-btn").click();

  await expect(page.locator(".workspace")).toBeVisible();
  await expect(page.locator("#settings-view")).toBeHidden();
});

test("mobile drawer opens and closes from workspace and settings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWorkspace(page);

  await page.locator("#mobile-menu-btn").click();
  await expect(page.locator("#sidebar")).toHaveClass(/drawer-open/);
  await expect(page.locator("#mobile-menu-btn")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#stats-card .stats-title")).toHaveText("On-device");
  await expect(page.locator("#stats-card #sidebar-ondevice-pct")).toBeVisible();
  await expect(page.locator(".sidebar-stats-track")).toBeHidden();
  await expect(page.locator("#sidebar .nano-status")).toHaveCount(0);
  await page.locator("#close-drawer-btn").click();
  await expect(page.locator("#sidebar")).not.toHaveClass(/drawer-open/);

  await page.locator("#mobile-menu-btn").click();
  await page.locator("#sidebar-profile-btn").click();
  await expect(page.locator("#settings-view")).toBeVisible();
  await expect(page.locator("#profile-nano-status-pill")).toBeVisible();
  await expect(page.locator("#sidebar")).not.toHaveClass(/drawer-open/);

  await page.locator("#settings-menu-btn").click();
  await expect(page.locator("#sidebar")).toHaveClass(/drawer-open/);
  await page.locator("#close-drawer-btn").click();
  await expect(page.locator("#sidebar")).not.toHaveClass(/drawer-open/);
});
