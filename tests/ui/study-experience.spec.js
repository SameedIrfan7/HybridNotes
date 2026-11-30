import { expect, test } from "@playwright/test";

test("mobile visitors can try the quiz and resume a sample note after refresh", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Nucleus", exact: true }).click();
  await expect(page.locator("#hero-sample-feedback")).toContainText("return tomorrow");
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("button", { name: "Mitochondrion", exact: true }).click();
  await expect(page.locator("#hero-sample-feedback")).toContainText("Correct");

  await page.locator("#launch-workspace-btn").click();
  await expect(page.locator("#demo-modal")).toBeHidden();
  await expect(page.getByText("Add", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Try a sample note" }).click();
  await expect(page.locator("#note-content")).toHaveValue(/Mitochondria produce most/);
  await expect(page.getByRole("button", { name: "Quiz me", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(async () => {
    const store = await import("/src/chat-store.js");
    return (await store.listChats()).some((note) => note.title === "Cell biology sample");
  })).toBe(true);
  await page.reload();
  await expect(page.locator("#note-title")).toHaveValue("Cell biology sample");
  await expect(page.locator("#note-content")).toHaveValue(/Mitochondria produce most/);
});

test("quiz explains answers, schedules misses, and shows the final score", async ({ page }) => {
  await page.goto("/");
  await page.locator("#nav-workspace-btn").click();
  await page.evaluate(async () => {
    const store = await import("/src/chat-store.js");
    await store.createChat({
      id: "quiz-flow-note",
      title: "Quiz flow",
      updatedAt: Date.now(),
      messages: [{
        id: "quiz-flow-message",
        role: "assistant",
        text: "Sample quiz",
        quizItems: [
          { q: "First question", options: ["A", "B"], answerIndex: 1, explanation: "B is correct." },
          { q: "Second question", options: ["A", "B"], answerIndex: 0, explanation: "A is correct." },
        ],
      }],
    });
    sessionStorage.setItem("hybridnotes_active_note", "quiz-flow-note");
  });
  await page.reload();
  await page.getByRole("button", { name: "Sure", exact: true }).click();
  await page.getByRole("button", { name: "A. A", exact: true }).click();
  await expect(page.getByText("B is correct.")).toBeVisible();
  await expect(page.getByText(/Study Loop review ·/)).toBeVisible();
  await expect(page.locator("#study-loop-count")).toHaveText(/^Next /);
  await page.getByRole("button", { name: "Next question" }).click();
  await page.getByRole("button", { name: "Sure", exact: true }).click();
  await page.getByRole("button", { name: "A. A", exact: true }).click();
  await page.getByRole("button", { name: "See results" }).click();
  await expect(page.getByText("Quiz complete · 1 / 2 correct · 1 added to Study Loop")).toBeVisible();
  await page.getByRole("button", { name: "Review answers" }).click();
  await expect(page.getByRole("heading", { name: "First question" })).toBeVisible();
});
