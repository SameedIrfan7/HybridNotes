import { test, expect } from "@playwright/test";

test("cloud review shows current prompt and image and requires an explicit choice", async ({ page }) => {
  await page.goto("/");
  for (const choice of ["Cancel", "Send to cloud"]) {
    await page.evaluate(async () => {
      const { reviewCloudRequest } = await import("/src/cloud-review.js");
      window.reviewResult = reviewCloudRequest([
        { role: "user", parts: [{ text: "Question from [EMAIL]" }, { inlineData: { mimeType: "image/png", data: "AA==" } }] }
      ]).then(() => "approved", error => error.name);
    });
    const dialog = page.getByRole("dialog", { name: "Review cloud request" });
    await expect(dialog.getByText("History", { exact: false })).toHaveCount(0);
    await expect(dialog.getByRole("heading", { name: "Current request" })).toBeVisible();
    await expect(dialog.getByText("Question from [EMAIL]")).toBeVisible();
    await expect(dialog.locator("img")).toHaveAttribute("src", "data:image/png;base64,AA==");
    await dialog.getByRole("button", { name: choice }).click();
    expect(await page.evaluate(() => window.reviewResult)).toBe(choice === "Cancel" ? "AbortError" : "approved");
  }
});
