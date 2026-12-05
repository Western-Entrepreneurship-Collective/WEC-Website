import { expect, test, type Page } from "@playwright/test";
import { PEOPLE, signIn } from "./support/helpers";
import { archiveFinanceEvent, seedFinanceEvent, seedRequest, setBudget } from "./support/finance";

test.describe.configure({ mode: "serial" });

// Finance on a phone: nothing scrolls sideways and every control is at least 44px tall.
// The shared phone project only runs responsive.spec, so the widths are set here.
const WIDTHS = [375, 390];

let event = "";
let waiting = "";
let review = "";
let preparing = "";
let huge = "";
let paidOver = "";
let overEvent = "";
let overBudget = "";
let noBudgetEvent = "";
let noBudget = "";

async function check(page: Page, label: string, scope = "main") {
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${label} scrolls sideways`).toBeLessThanOrEqual(1);
  const small = await page.evaluate(sel => {
    const out: string[] = [];
    for (const el of document.querySelectorAll(`${sel} a[href], ${sel} button, ${sel} input:not([type="hidden"]), ${sel} select, ${sel} textarea, ${sel} summary, ${sel} label.os-btn`)) {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (box.width <= 1 || box.height <= 1 || style.visibility === "hidden" || style.display === "none") continue;
      if (box.height < 43.5) out.push(`${el.tagName.toLowerCase()} "${(el.textContent || (el as HTMLInputElement).name || "").trim().slice(0, 30)}" is ${Math.round(box.height)}px`);
    }
    return out;
  }, scope);
  expect(small, `${label} has small controls`).toEqual([]);
}

test.beforeAll(async () => {
  event = await seedFinanceEvent("Phone check night");
  await setBudget(event, 600);
  waiting = await seedRequest(event, PEOPLE.vpEvents, "Stage banner with a rather long name to see how it wraps", 120, "requested");
  await seedRequest(event, PEOPLE.dirContent, "Markers", 18.4, "approved");
  review = await seedRequest(event, PEOPLE.vpEvents, "Catering trays", 200, "reimbursement_submitted", { approved: 200, actual: 235.75, boughtDaysAgo: 6 });
  await seedRequest(event, PEOPLE.vpEvents, "Name tags", 40, "reimbursement_approved");
  await seedRequest(event, PEOPLE.vpEvents, "Table covers", 60, "reimbursed");
  preparing = await seedRequest(event, PEOPLE.vpEvents, "Printed programs", 75, "approved");
  huge = await seedRequest(event, PEOPLE.vpEvents, "Gala hall booking", 12345678.9, "reimbursement_submitted", { approved: 12345678.9, actual: 12345678.9 });
  paidOver = await seedRequest(event, PEOPLE.vpEvents, "Folding tables", 100, "reimbursed", { approved: 100, actual: 130 });
  overEvent = await seedFinanceEvent("Phone over budget night");
  await setBudget(overEvent, 100);
  await seedRequest(overEvent, PEOPLE.dirContent, "Venue deposit", 80, "approved");
  overBudget = await seedRequest(overEvent, PEOPLE.vpEvents, "Sound equipment rental with a rather long name", 50, "requested");
  noBudgetEvent = await seedFinanceEvent("Phone no budget night");
  noBudget = await seedRequest(noBudgetEvent, PEOPLE.vpEvents, "Photo booth hire", 90, "requested");
});

test.afterAll(async () => {
  await archiveFinanceEvent(event);
  await archiveFinanceEvent(overEvent);
  await archiveFinanceEvent(noBudgetEvent);
});

for (const width of WIDTHS) {
  test.describe(`${width}px wide`, () => {
    test.use({ viewport: { width, height: 812 } });

    test("the VP Finance's screens", async ({ page }) => {
      await signIn(page, PEOPLE.vpFinance);
      await page.goto("/os/finance");
      await expect(page.getByRole("heading", { name: /To pay back/ })).toBeVisible();
      await check(page, "overview");
      await page.goto("/os/finance/requests");
      await expect(page.getByRole("status")).toContainText("requests");
      await check(page, "requests");
      await page.goto(`/os/finance/requests?event=${event}&show=unpaid&sort=largest`);
      await check(page, "requests, filtered to one event");
      await page.goto("/os/finance/requests?show=requested&sort=event");
      await expect(page.getByRole("heading", { name: /^Phone over budget night \(/ })).toBeVisible();
      await check(page, "requests, grouped by event");
      await page.goto("/os/finance/budget?sort=left");
      await expect(page.locator(".os-fin-events > li", { hasText: "Phone check night" })).toBeVisible();
      await check(page, "budget, sorted");
      await page.goto("/os/finance/budget");
      await expect(page.locator(".os-fin-events > li", { hasText: "Phone check night" })).toBeVisible();
      await check(page, "budget");
      await page.goto(`/os/finance/${waiting}`);
      await check(page, "decide a request");
      await page.goto(`/os/finance/${review}`);
      await expect(page.getByText("over what was approved")).toBeVisible();
      await expect(page.getByText("Bought before it was approved.")).toBeVisible();
      await expect(page.getByText("Approving this pays back only the approved $200.00.")).toBeVisible();
      await expect(page.locator(".os-fin-compare > div", { hasText: "Will be paid back" })).toContainText("$200.00");
      await check(page, "review a reimbursement");
      await page.goto(`/os/finance/${paidOver}`);
      await expect(page.locator(".os-dl div", { hasText: "Paid back" })).toContainText("$100.00");
      await expect(page.locator(".os-dl div", { hasText: "Paid" }).first()).toContainText("$130.00");
      await check(page, "a reimbursement paid over what was approved");
      await page.goto(`/os/finance/${overBudget}`);
      await expect(page.getByTestId("budget-warning")).toContainText("Approving $50.00 takes this event $30.00 over its budget of $100.00.");
      await check(page, "approve a request that goes over budget");
      await page.goto(`/os/finance/${noBudget}`);
      await expect(page.getByTestId("budget-warning")).toContainText("This event has no budget set.");
      await check(page, "approve a request for an event with no budget");
      await page.goto(`/os/events/${event}`);
      await check(page, "event finance", "#finance");
    });

    test("the admin Permissions screen", async ({ page }) => {
      await signIn(page, PEOPLE.admin);
      await page.goto("/os/admin/permissions");
      const row = page.getByTestId("fixed-permission");
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeVisible();
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, "permissions scrolls sideways").toBeLessThanOrEqual(1);
      const box = await row.locator(".os-matrix-fixed").boundingBox();
      const width = page.viewportSize()!.width;
      expect(box!.x, "read-only row starts off screen").toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, "read-only row is cut off on the right").toBeLessThanOrEqual(width);
    });

    test("the requester's screens", async ({ page }) => {
      await signIn(page, PEOPLE.vpEvents);
      await page.goto("/os/finance");
      await check(page, "your requests");
      await page.goto(`/os/finance/new?event=${event}`);
      await check(page, "new request");
      await page.goto(`/os/finance/${waiting}`);
      await check(page, "change a request");
      await page.goto(`/os/finance/${preparing}`);
      await expect(page.getByText("Add a receipt")).toBeVisible();
      await check(page, "ask to be paid back");
      await page.getByLabel("What you paid").fill("99.00");
      await expect(page.getByTestId("payback-line")).toHaveText("You paid $99.00 and $75.00 was approved, so you get back $75.00.");
      await check(page, "ask to be paid back, over what was approved");
      await page.goto(`/os/finance/${review}`);
      await expect(page.getByTestId("payback-note")).toHaveText("You paid $235.75 and $200.00 was approved, so $200.00 is what you get back.");
      await check(page, "a sent reimbursement paid over what was approved");
      await page.goto(`/os/events/${event}`);
      await expect(page.locator("#finance").getByRole("link", { name: "Request an expense" })).toBeVisible();
      await expect(page.locator("#finance").getByText("Markers")).toHaveCount(0);
      await expect(page.locator("#finance .os-fin-tiles")).toHaveCount(0);
      await check(page, "event finance", "#finance");
    });

    test("an eight-digit amount does not push the screens sideways", async ({ page }) => {
      await signIn(page, PEOPLE.vpFinance);
      await page.goto("/os/finance");
      await expect(page.getByText("$12,345,678.90").first()).toBeVisible();
      await check(page, "overview with a huge amount");
      await page.goto("/os/finance/requests?sort=largest");
      await expect(page.getByText("$12,345,678.90").first()).toBeVisible();
      await check(page, "requests with a huge amount");
      await page.goto("/os/finance/requests?sort=event");
      await check(page, "requests grouped by event with a huge amount");
      await page.goto(`/os/finance/${huge}`);
      await expect(page.getByText("$12,345,678.90").first()).toBeVisible();
      await check(page, "request with a huge amount");
      await page.goto("/os/finance/budget");
      await check(page, "budget with a huge amount");
      await page.goto(`/os/events/${event}`);
      await check(page, "event finance with a huge amount", "#finance");
    });

    test("the confirm dialog fits", async ({ page }) => {
      await signIn(page, PEOPLE.vpEvents);
      await page.goto(`/os/finance/${waiting}`);
      await page.getByRole("button", { name: "Withdraw request" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await check(page, "withdraw dialog", "dialog[open]");
    });
  });
}
