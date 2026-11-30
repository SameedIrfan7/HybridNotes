import { expect, test } from "@playwright/test";
test("planner saves one editable plan and exports a topic pack", async ({ page }) => {
  await page.goto("/");
  await page.locator("#nav-workspace-btn").click();
  await page.locator("#try-sample-note").click();
  await page.locator("#learning-hub-btn").click();
  const hub = page.getByRole("dialog", { name: "Study planner and Teach it back" });
  await expect(hub).toBeVisible();
  await page.getByLabel("Exam date", { exact: true }).fill("2030-12-01");
  await page.getByLabel("Minutes available today").fill("10");
  await page.getByRole("button", { name: "Build my session" }).click();
  await page.getByRole("button", { name: "Build my session" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download study pack" }).click();
  expect((await download).suggestedFilename()).toBe("hybridnotes-study-pack.json");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect.poll(() => page.evaluate(async () => {
    const { listChats } = await import("/src/chat-store.js");
    return (await listChats()).flatMap(n => n.messages).filter(m => m.learningPlan).length;
  })).toBe(1);
});
