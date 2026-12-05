import { expect, test, type Page } from "@playwright/test";
import { PEOPLE, signIn } from "./support/helpers";
import { archiveFinanceEvent, rejectReimbursement, seedFinanceEvent, seedRequest, setBudget } from "./support/finance";

test.describe.configure({ mode: "serial" });

let alpha = "";
let beta = "";
let gamma = "";
let empty = "";
let before = { waiting: { count: 0, sum: 0 }, unpaid: { count: 0, sum: 0 }, receipts: 0 };

const money = (text: string) => Number(text.replace(/[^0-9.-]/g, ""));

async function tiles(page: Page) {
  await page.goto("/os/finance");
  const read = async (name: string) => page.locator(".os-fin-tile", { hasText: name });
  const waiting = await read("Waiting for approval");
  const unpaid = await read("Approved, not paid back yet");
  const receipts = await read("Receipts missing");
  return {
    waiting: { count: Number(await waiting.locator("strong").innerText()), sum: money(await waiting.locator("small").innerText()) },
    unpaid: { count: Number(await unpaid.locator("strong").innerText()), sum: money(await unpaid.locator("small").innerText()) },
    receipts: Number(await receipts.locator("strong").innerText()),
  };
}

const rowsOf = (page: Page) => page.locator(".os-fin-list > .os-fin-row .os-fin-title");
const titles = async (page: Page) => (await rowsOf(page).allInnerTexts()).map(t => t.trim());

test.beforeAll(async ({ browser }) => {
  alpha = await seedFinanceEvent("Dash alpha night");
  beta = await seedFinanceEvent("Dash beta night");
  gamma = await seedFinanceEvent("Dash gamma night");
  empty = await seedFinanceEvent("Dash empty night");
  const page = await browser.newPage();
  await signIn(page, PEOPLE.vpFinance);
  before = await tiles(page);
  await page.close();

  await setBudget(alpha, 1000);
  await seedRequest(alpha, PEOPLE.vpEvents, "Alpha requested", 100, "requested");
  await seedRequest(alpha, PEOPLE.vpEvents, "Alpha approved", 200, "approved");
  await seedRequest(alpha, PEOPLE.vpEvents, "Alpha submitted", 300, "reimbursement_submitted", { approved: 300, actual: 350, noReceiptReason: null });
  await seedRequest(alpha, PEOPLE.vpEvents, "Alpha to pay", 40, "reimbursement_approved");
  await seedRequest(alpha, PEOPLE.vpEvents, "Alpha paid", 60, "reimbursed", { noReceiptReason: null });
  await rejectReimbursement(await seedRequest(alpha, PEOPLE.vpEvents, "Alpha turned down", 150, "reimbursement_submitted"));
  await setBudget(beta, 100);
  await seedRequest(beta, PEOPLE.dirContent, "Beta deposit", 150, "approved");
  await seedRequest(beta, PEOPLE.dirContent, "Beta extra", 25, "requested");
  await seedRequest(gamma, PEOPLE.vpEvents, "Gamma snacks", 10, "requested");
});

test.afterAll(async () => {
  for (const id of [alpha, beta, gamma, empty]) if (id) await archiveFinanceEvent(id);
});

test("the overview counts what is outstanding and links into the filtered list", async ({ page }) => {
  await signIn(page, PEOPLE.vpFinance);
  const now = await tiles(page);
  expect(now.waiting.count - before.waiting.count).toBe(3);
  expect(now.waiting.sum - before.waiting.sum).toBeCloseTo(135, 2);
  expect(now.unpaid.count - before.unpaid.count).toBe(4);
  expect(now.unpaid.sum - before.unpaid.sum).toBeCloseTo(690, 2);
  expect(now.receipts - before.receipts).toBe(1);

  const tabs = page.getByRole("navigation", { name: "Section" });
  await expect(tabs.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: "Requests" })).toHaveAttribute("href", "/os/finance/requests");
  await expect(tabs.getByRole("link", { name: "Budgets" })).toHaveAttribute("href", "/os/finance/budget");
  await expect(page.getByRole("heading", { name: "Waiting on you" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Waiting for approval \(\d+\)$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^To pay back \(\d+\)$/ })).toBeVisible();
  await expect(page.getByText("All requests")).toHaveCount(0);

  await page.locator(".os-fin-tile", { hasText: "Receipts missing" }).click();
  await expect(page).toHaveURL(/\/os\/finance\/requests\?show=noreceipt$/);
  await expect(page.locator("select[name=show]")).toHaveValue("noreceipt");
  await expect.poll(() => titles(page)).toContain("Alpha to pay");
  expect(await titles(page)).not.toContain("Alpha submitted");
});

test("the overview shows the year's numbers, what is over budget and each event's spending", async ({ page }) => {
  await signIn(page, PEOPLE.vpFinance);
  await page.goto("/os/finance");
  await expect(page.getByRole("heading", { name: /^How finance is doing, / })).toBeVisible();
  await expect(page.getByLabel("Totals").locator(".os-fin-tiles")).toContainText("Budget");

  const over = page.locator(".os-fin-sub", { hasText: "Over budget" }).locator("xpath=following-sibling::ul[1]");
  await expect(over.locator(".os-fin-row", { hasText: "Dash beta night" })).toContainText("Over budget by $50.00");
  await expect(over.locator(".os-fin-row", { hasText: "Dash alpha night" })).toHaveCount(0);

  const row = (name: string) => page.locator(".os-fin-eventrow", { hasText: name });
  await expect(row("Dash alpha night")).toContainText("$400.00 spent of $1,000.00");
  await expect(row("Dash alpha night")).not.toContainText("Over budget");
  await expect(row("Dash beta night")).toContainText("$0.00 spent of $100.00");
  await expect(row("Dash beta night")).not.toContainText(" left");
  await expect(row("Dash alpha night")).toContainText(" left");
  await expect(row("Dash beta night")).toContainText("Over budget by $50.00");
  await expect(row("Dash gamma night")).toContainText("No budget set");
  await expect(row("Dash empty night").getByRole("link")).toHaveCount(0);
  await expect(row("Dash alpha night").getByRole("link", { name: "Dash alpha night" })).toHaveAttribute("href", `/os/finance/requests?event=${alpha}`);
});

test("the requests page filters by event, and shows that event's numbers", async ({ page }) => {
  await signIn(page, PEOPLE.vpFinance);
  await page.goto("/os/finance/requests");
  await expect(page.locator("select[name=event]").locator("option", { hasText: "Dash gamma night" })).toHaveCount(1);
  await expect(page.locator("select[name=event]").locator("option", { hasText: "Dash empty night" })).toHaveCount(0);
  await page.locator("select[name=event]").selectOption({ label: "Dash alpha night" });
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(new RegExp(`event=${alpha}`));
  await expect.poll(async () => (await titles(page)).sort()).toEqual(["Alpha approved", "Alpha paid", "Alpha requested", "Alpha submitted", "Alpha to pay", "Alpha turned down"]);
  await expect(page.getByRole("status")).toHaveText("6 requests, $850.00 in total");
  await expect(page.getByRole("heading", { name: "Dash alpha night" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the event page" })).toHaveAttribute("href", `/os/events/${alpha}`);
  const tile = (name: string) => page.locator(`.os-fin-tiles > div:has(dt:text-is("${name}")) dd`);
  await expect(tile("Budget")).toHaveText("$1,000.00");
  await expect(tile("Spent")).toHaveText("$400.00");
  await expect(tile("Left")).toHaveText("$400.00");
  await expect(page.getByRole("link", { name: "Clear" })).toBeVisible();

  await page.goto("/os/finance/requests?event=" + beta);
  await expect.poll(() => titles(page)).toEqual(["Beta extra", "Beta deposit"]);
});

test("status filters pick the right requests", async ({ page }) => {
  await signIn(page, PEOPLE.vpFinance);
  const expected: Record<string, string[]> = {
    all: ["Alpha approved", "Alpha paid", "Alpha requested", "Alpha submitted", "Alpha to pay", "Alpha turned down"],
    requested: ["Alpha requested"],
    unpaid: ["Alpha approved", "Alpha submitted", "Alpha to pay"],
    review: ["Alpha submitted"],
    topay: ["Alpha to pay"],
    paid: ["Alpha paid"],
    closed: ["Alpha turned down"],
    noreceipt: ["Alpha to pay"],
  };
  for (const [show, items] of Object.entries(expected)) {
    await page.goto(`/os/finance/requests?event=${alpha}&show=${show}`);
    await expect.poll(async () => (await titles(page)).sort(), show).toEqual(items);
  }
  await page.goto(`/os/finance/requests?event=${alpha}&show=closed`);
  await expect(page.locator("select[name=show]")).toHaveValue("closed");
  await page.goto(`/os/finance/requests?event=${gamma}&show=paid`);
  await expect(page.getByText("No requests match.")).toBeVisible();
  await page.getByRole("link", { name: "Clear the filters to see every request." }).click();
  await expect(page).toHaveURL(/\/os\/finance\/requests$/);
});

test("each sort order, and unknown values fall back", async ({ page }) => {
  await signIn(page, PEOPLE.vpFinance);
  const order: Record<string, string[]> = {
    newest: ["Alpha turned down", "Alpha paid", "Alpha to pay", "Alpha submitted", "Alpha approved", "Alpha requested"],
    oldest: ["Alpha requested", "Alpha approved", "Alpha submitted", "Alpha to pay", "Alpha paid", "Alpha turned down"],
    largest: ["Alpha submitted", "Alpha approved", "Alpha turned down", "Alpha requested", "Alpha paid", "Alpha to pay"],
    smallest: ["Alpha to pay", "Alpha paid", "Alpha requested", "Alpha turned down", "Alpha approved", "Alpha submitted"],
  };
  for (const [sort, items] of Object.entries(order)) {
    await page.goto(`/os/finance/requests?event=${alpha}&sort=${sort}`);
    await expect.poll(() => titles(page), sort).toEqual(items);
  }
  await page.goto(`/os/finance/requests?event=not-an-event&show=nonsense&sort=sideways`);
  await expect(page.locator("select[name=event]")).toHaveValue("");
  await expect(page.locator("select[name=show]")).toHaveValue("all");
  await expect(page.locator("select[name=sort]")).toHaveValue("newest");
  await expect(page.getByRole("status")).toContainText("requests");
  await expect.poll(() => titles(page)).toContain("Alpha requested");
  await expect(page.getByRole("link", { name: "Clear" })).toHaveCount(0);
});

test("sorting by event groups the list under a heading per event", async ({ page }) => {
  await signIn(page, PEOPLE.vpFinance);
  await page.goto("/os/finance/requests?sort=event");
  await expect(page.getByRole("heading", { level: 2, name: /^Dash alpha night/ })).toBeVisible();
  const headings = await page.getByRole("heading", { level: 2, name: /^Dash / }).allInnerTexts();
  expect(headings).toEqual(["Dash alpha night (6 requests, $850.00)", "Dash beta night (2 requests, $175.00)", "Dash gamma night (1 request, $10.00)"]);
  const alphaGroup = page.locator(".os-section", { has: page.getByRole("heading", { name: /^Dash alpha night/ }) });
  await expect(alphaGroup.locator(".os-fin-row")).toHaveCount(6);
  await expect(alphaGroup.locator(".os-fin-row").first()).toContainText("Alpha turned down");
});

test("budgets can be sorted, and each event links to its expenses", async ({ page }) => {
  await signIn(page, PEOPLE.vpFinance);
  await page.goto("/os/finance/budget");
  await expect(page.getByRole("navigation", { name: "Section" }).getByRole("link", { name: "Budgets" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Back to requests" })).toHaveCount(0);
  const order = async () => (await page.locator(".os-fin-events .os-fin-event .os-fin-title").allInnerTexts()).filter(t => t.startsWith("Dash "));
  expect(await order()).toEqual(["Dash alpha night", "Dash beta night", "Dash gamma night", "Dash empty night"]);

  const sorts = page.getByRole("navigation", { name: "Sort events" });
  await sorts.getByRole("link", { name: "By name" }).click();
  await expect(page).toHaveURL(/year=.*sort=name|sort=name.*year=/);
  await expect.poll(order).toEqual(["Dash alpha night", "Dash beta night", "Dash empty night", "Dash gamma night"]);
  await sorts.getByRole("link", { name: "Least left" }).click();
  await expect.poll(async () => (await order()).slice(0, 2)).toEqual(["Dash beta night", "Dash alpha night"]);
  await sorts.getByRole("link", { name: "Most spent" }).click();
  await expect.poll(async () => (await order())[0]).toBe("Dash alpha night");

  const card = (name: string) => page.locator(".os-fin-event", { hasText: name });
  await expect(card("Dash beta night")).toContainText("Over budget by $50.00");
  await expect(card("Dash alpha night")).not.toContainText("Over budget");
  await expect(card("Dash alpha night").getByRole("link", { name: "See 6 expenses" })).toHaveAttribute("href", `/os/finance/requests?event=${alpha}`);
  await expect(card("Dash beta night").getByRole("link", { name: "See 2 expenses" })).toBeVisible();
  await expect(card("Dash gamma night").getByRole("link", { name: "See 1 expense" })).toBeVisible();
  await expect(card("Dash empty night").getByText("No expenses yet")).toBeVisible();
  await expect(card("Dash empty night").getByRole("link", { name: /^See / })).toHaveCount(0);
});

test("a requester and a non-finance exec get a 404 and no tabs", async ({ page }) => {
  for (const who of [PEOPLE.vpEvents, PEOPLE.dirContent]) {
    await signIn(page, who);
    await page.goto("/os/finance/requests");
    await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
    await page.goto("/os/finance");
    await expect(page.getByRole("heading", { name: "Your expense requests" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Section" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Budgets" })).toHaveCount(0);
    await expect(page.locator(".os-fin-tile")).toHaveCount(0);
  }
});
