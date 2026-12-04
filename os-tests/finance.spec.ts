import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PEOPLE, signIn } from "./support/helpers";
import { archiveFinanceEvent, rejectReimbursement, seedFinanceEvent, seedRequest, setBudget } from "./support/finance";

test.describe.configure({ mode: "serial" });

let event = "";
let banners = "";
let posters = "";
let snacks = "";
let warningEvent = "";

test.afterAll(async () => {
  if (event) await archiveFinanceEvent(event);
  if (warningEvent) await archiveFinanceEvent(warningEvent);
});

const open = async (page: Page, id: string) => page.goto(`/os/finance/${id}`);
const idOf = (page: Page) => page.url().split("/").pop()!;

async function ask(page: Page, item: string, amount: string) {
  await page.goto(`/os/finance/new?event=${event}`);
  await page.getByLabel("What are you buying?").fill(item);
  await page.getByLabel("Estimate").fill(amount);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("heading", { name: item })).toBeVisible();
  return idOf(page);
}

test("people on an event ask for money, and a non-lead sees only their own", async ({ page }) => {
  event = await seedFinanceEvent("Finance night");

  await signIn(page, PEOPLE.vpEvents);
  banners = await ask(page, "Banners", "120.00");
  posters = await ask(page, "Posters", "50");

  // A bad amount is refused in words, not with a failure.
  await page.goto(`/os/finance/new?event=${event}`);
  await page.getByLabel("What are you buying?").fill("Pens");
  await page.getByLabel("Estimate").fill("12.505");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.locator(".os-form-error")).toContainText("dollars and cents");

  await signIn(page, PEOPLE.dirContent);
  snacks = await ask(page, "Snacks", "30.00");
  await page.goto("/os/finance");
  await expect(page.getByRole("heading", { name: "Your expense requests" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Snacks" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Banners" })).toHaveCount(0);
  await open(page, banners);
  await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await page.goto(`/os/events/${event}`);
  const section = page.locator("#finance");
  await expect(section.getByRole("link", { name: "Snacks" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Banners" })).toHaveCount(0);
  await expect(section.getByText("Budget", { exact: true })).toHaveCount(0);
  await expect(section.getByRole("link", { name: "Request an expense" })).toBeVisible();

  // The event's lead, who is not the VP Finance, is treated the same: their own two, no one else's, no numbers.
  await signIn(page, PEOPLE.vpEvents);
  await page.goto(`/os/events/${event}`);
  await expect(section.getByRole("link", { name: "Banners" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Posters" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Snacks" })).toHaveCount(0);
  await expect(section.getByRole("link", { name: "Request an expense" })).toBeVisible();
  await expect(section.locator(".os-fin-tiles")).toHaveCount(0);
  await expect(section.getByText("No budget set")).toHaveCount(0);
  await expect(section.getByRole("button", { name: "Save budget" })).toHaveCount(0);
  await open(page, snacks);
  await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await page.goto("/os/finance");
  await expect(page.getByRole("link", { name: "Snacks" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Banners" })).toBeVisible();

  // The VP Finance sees all three, with the numbers.
  await signIn(page, PEOPLE.vpFinance);
  await page.goto(`/os/events/${event}`);
  await expect(section.getByRole("link", { name: "Snacks" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Banners" })).toBeVisible();
  await expect(section.getByText("No budget set")).toBeVisible();
});

test("someone off the event finds nothing: not the request, not the section", async ({ page }) => {
  await signIn(page, PEOPLE.vpOutreach);
  await open(page, banners);
  await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await page.goto(`/os/events/${event}`);
  await expect(page.getByRole("heading", { name: "Finance night" })).toBeVisible();
  await expect(page.locator("#finance")).toHaveCount(0);
  await expect(page.getByText("Banners")).toHaveCount(0);
  await page.goto("/os/finance/budget");
  await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await page.goto("/os/finance");
  await expect(page.getByRole("heading", { name: "Your expense requests" })).toBeVisible();
  await expect(page.getByText("Banners")).toHaveCount(0);
});

test("the VP Finance approves, rejects, and sets the budget", async ({ page }) => {
  await signIn(page, PEOPLE.vpFinance);
  await page.goto("/os/finance");
  await expect(page.getByRole("heading", { name: /Waiting for approval \(\d+\)/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Banners" }).first()).toBeVisible();

  await open(page, banners);
  await expect(page.getByLabel("Amount to approve")).toHaveValue("120.00");
  await page.getByLabel("Amount to approve").fill("100.00");
  await page.getByRole("button", { name: "Approve request" }).click();
  await expect(page.getByText("Waiting for approval")).toHaveCount(0);
  await expect(page.locator(".os-pill")).toHaveText("Approved");
  await expect(page.locator(".os-timeline")).toContainText("Approved by");

  await open(page, posters);
  await page.getByRole("button", { name: "Approve request" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Approved");

  // Rejecting takes a reason.
  await open(page, snacks);
  await page.getByRole("button", { name: "Reject request" }).click();
  await expect(page.locator(".os-form-error")).toContainText("Say why");
  await page.getByLabel("Amount to approve").fill("");
  await page.getByLabel("Note").fill("Food is covered by the venue.");
  await page.getByRole("button", { name: "Reject request" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Rejected");
  await expect(page.locator(".os-timeline")).toContainText("Food is covered by the venue.");

  await page.goto(`/os/events/${event}`);
  const section = page.locator("#finance");
  await section.getByLabel(/^Budget/).fill("500");
  await section.getByRole("button", { name: "Save budget" }).click();
  await expect(section.getByRole("status")).toContainText("Budget saved");
  await expect(section.locator(".os-fin-tiles")).toContainText("$500.00");
  await expect(section.getByText("Estimate from the event form: $800.00")).toBeVisible();
});

test("a reimbursement with no receipt needs a reason, can be sent back, and is paid back", async ({ page }) => {
  await signIn(page, PEOPLE.vpEvents);
  await open(page, banners);
  await expect(page.getByRole("heading", { name: "Receipts" })).toBeVisible();
  await expect(page.getByLabel("Purchase date")).toHaveAttribute("max", /^\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByTestId("payback-line")).toHaveText("Approved: $100.00. You get back what you paid, up to $100.00.");
  await page.getByLabel("What you paid").fill("110.00");
  await expect(page.getByTestId("payback-line")).toHaveText("You paid $110.00 and $100.00 was approved, so you get back $100.00.");
  await page.getByRole("button", { name: "Send for reimbursement" }).click();
  await expect(page.locator(".os-form-error")).toContainText("Add the receipt, or say why there isn't one.");
  // A refusal keeps what was typed.
  await expect(page.getByLabel("What you paid")).toHaveValue("110.00");
  await page.getByLabel("If you don't have a receipt, say why").fill("The shop only gave a verbal quote and a card slip.");
  await page.getByRole("button", { name: "Send for reimbursement" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Reimbursement sent");
  await expect(page.getByTestId("payback-note")).toHaveText("You paid $110.00 and $100.00 was approved, so $100.00 is what you get back.");

  await signIn(page, PEOPLE.vpFinance);
  await open(page, banners);
  await expect(page.getByText("$10.00 over what was approved.")).toBeVisible();
  await expect(page.getByText("Approving this pays back only the approved $100.00.")).toBeVisible();
  await expect(page.locator(".os-fin-compare > div", { hasText: "Will be paid back" })).toContainText("$100.00");
  await expect(page.getByText("The shop only gave a verbal quote and a card slip.")).toBeVisible();
  await page.getByRole("button", { name: "Send back" }).click();
  await expect(page.locator(".os-form-error")).toContainText("Say what needs to change");
  await page.getByLabel("Note").fill("Add the card slip photo.");
  await page.getByRole("button", { name: "Send back" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Sent back");

  await signIn(page, PEOPLE.vpEvents);
  await open(page, banners);
  await expect(page.locator(".os-alert")).toContainText("Add the card slip photo.");
  await expect(page.getByLabel("What you paid")).toHaveValue("110.00");
  await page.getByRole("button", { name: "Send reimbursement again" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Reimbursement sent");

  await signIn(page, PEOPLE.vpFinance);
  await open(page, banners);
  await page.getByRole("button", { name: "Approve reimbursement" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Reimbursement approved");
  await expect(page.getByText("Send $100.00 to")).toBeVisible();
  await expect(page.getByText("They paid $110.00, but only $100.00 was approved.")).toBeVisible();
  await page.goto("/os/finance");
  await expect(page.locator(".os-fin-row", { hasText: "Banners" }).first().locator(".os-fin-amount")).toHaveText(/Spent\s*\$100\.00/);
  await open(page, banners);
  await page.getByRole("button", { name: "Mark paid back" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Paid back");
  await expect(page.locator(".os-timeline")).toContainText("Paid back by");
  await expect(page.locator(".os-timeline")).toContainText("$100.00");
  await expect(page.locator(".os-timeline")).toContainText("$110.00");

  await signIn(page, PEOPLE.vpEvents);
  await open(page, banners);
  await expect(page.getByTestId("payback-note")).toHaveText("You paid $110.00 and $100.00 was approved, so you were paid back $100.00.");
  await expect(page.locator(".os-dl div", { hasText: "Paid back" })).toContainText("$100.00");
  await expect(page.locator(".os-dl div", { hasText: "Paid" }).first()).toContainText("$110.00");
});

test("a reimbursement with a real receipt uploaded from the page", async ({ page }) => {
  await signIn(page, PEOPLE.vpEvents);
  await open(page, posters);
  await page.waitForLoadState("networkidle");
  await page.locator('input[type="file"]').setInputFiles(path.join(__dirname, "support/receipt.txt"));
  const files = page.locator(".os-fin-files");
  await expect(files.getByRole("link", { name: "receipt.txt" })).toBeVisible();

  // A receipt can be taken off again while the reimbursement is still being prepared.
  await page.getByRole("button", { name: "Remove receipt.txt" }).click();
  await page.getByRole("button", { name: "Yes, continue" }).click();
  await expect(files).toHaveCount(0);
  await page.locator('input[type="file"]').setInputFiles(path.join(__dirname, "support/receipt.txt"));
  await expect(files.getByRole("link", { name: "receipt.txt" })).toBeVisible();

  await page.getByLabel("What you paid").fill("48.50");
  await page.getByRole("button", { name: "Send for reimbursement" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Reimbursement sent");
  await expect(page.getByRole("link", { name: "receipt.txt" })).toBeVisible();
  // Once sent, the receipt can't be changed.
  await expect(page.getByRole("button", { name: /Remove/ })).toHaveCount(0);

  await signIn(page, PEOPLE.vpFinance);
  await open(page, posters);
  await expect(page.getByRole("link", { name: "receipt.txt" })).toBeVisible();
  await expect(page.getByText("over what was approved")).toHaveCount(0);
  await page.getByRole("button", { name: "Approve reimbursement" }).click();
  await page.getByRole("button", { name: "Mark paid back" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Paid back");
});

test("the budget page adds up what happened, for the VP Finance only", async ({ page }) => {
  await signIn(page, PEOPLE.vpFinance);
  await page.goto("/os/finance/budget");
  const card = page.locator(".os-fin-events > li", { hasText: "Finance night" });
  const tile = (name: string) => card.locator(`.os-fin-tiles > div:has(dt:text-is("${name}")) dd`);
  await expect(tile("Budget")).toHaveText("$500.00");
  await expect(tile("Waiting for approval")).toHaveText("$0.00");
  await expect(tile("Approved")).toHaveText("$150.00");
  await expect(tile("Spent")).toHaveText("$148.50");
  await expect(tile("Paid back")).toHaveText("$148.50");
  await expect(tile("Left")).toHaveText("$351.50");
  await expect(card.getByText("Estimate from the event form: $800.00")).toBeVisible();
  await expect(card.getByRole("link", { name: "Finance night" })).toHaveAttribute("href", `/os/events/${event}`);

  await signIn(page, PEOPLE.vpEvents);
  await page.goto("/os/finance/budget");
  await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await page.goto(`/os/events/${event}`);
  await expect(page.locator("#finance .os-fin-tiles")).toHaveCount(0);
  await expect(page.locator("#finance")).not.toContainText("$351.50");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Expenses" })).toBeVisible();
});

test("approving warns, but does not block, when it takes the event past its budget or it has none", async ({ page }) => {
  warningEvent = await seedFinanceEvent("Warning night");
  const first = await seedRequest(warningEvent, PEOPLE.vpEvents, "Sound system", 200, "requested");
  const second = await seedRequest(warningEvent, PEOPLE.vpEvents, "Lighting rig", 120, "requested");
  const warning = page.getByTestId("budget-warning");

  await signIn(page, PEOPLE.vpEvents);
  await open(page, first);
  await expect(warning, "the requester never sees it").toHaveCount(0);

  await signIn(page, PEOPLE.vpFinance);
  await open(page, first);
  await expect(warning).toContainText("This event has no budget set.");
  await expect(warning).toContainText("You can still approve");
  await page.getByRole("button", { name: "Approve request" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Approved");

  await setBudget(warningEvent, 300);
  await open(page, second);
  await expect(warning).toHaveText(/Approving \$120\.00 takes this event \$20\.00 over its budget of \$300\.00\./);
  await expect(warning).toContainText("This uses the amount they asked for");
  await page.getByRole("button", { name: "Approve request" }).click();
  await expect(page.locator(".os-pill")).toHaveText("Approved");
  await expect(page.locator(".os-form-error")).toHaveCount(0);

  const roomy = await seedRequest(warningEvent, PEOPLE.vpEvents, "Name stickers", 40, "requested");
  await setBudget(warningEvent, 1000);
  await open(page, roomy);
  await expect(page.getByRole("button", { name: "Approve request" })).toBeVisible();
  await expect(warning, "under budget gives no warning").toHaveCount(0);
  await setBudget(warningEvent, 360);
  await open(page, roomy);
  await expect(warning, "exactly on budget gives no warning").toHaveCount(0);
  await setBudget(warningEvent, 359);
  await open(page, roomy);
  await expect(warning).toContainText("takes this event $1.00 over its budget of $359.00.");
});

test("an event lead who did not ask cannot open the request", async ({ page }) => {
  await signIn(page, PEOPLE.dirContent);
  const tape = await ask(page, "Tape", "20.00");

  await signIn(page, PEOPLE.vpEvents);
  await open(page, tape);
  await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await expect(page.getByText("Tape")).toHaveCount(0);
});

test("a receipt link is a 404 for anyone who cannot see the request", async ({ page }) => {
  await signIn(page, PEOPLE.vpEvents);
  await open(page, posters);
  const href = await page.getByRole("link", { name: "receipt.txt" }).getAttribute("href");
  expect(href).toMatch(/^\/os\/attachments\/[0-9a-f-]{36}$/);

  expect((await page.request.get(href!, { maxRedirects: 0 })).status(), "the requester gets the file").toBe(302);
  for (const who of [PEOPLE.vpOutreach, PEOPLE.dirContent]) {
    await signIn(page, who);
    const response = await page.request.get(href!, { maxRedirects: 0 });
    expect(response.status(), who).toBe(404);
  }
});

test("a system administrator sees no expense data", async ({ page }) => {
  await signIn(page, PEOPLE.admin);
  await page.goto("/os/finance");
  await expect(page.getByRole("heading", { name: "Your expense requests" })).toBeVisible();
  for (const item of ["Banners", "Posters", "Snacks", "Tape"]) await expect(page.getByText(item)).toHaveCount(0);
  for (const path of [`/os/finance/${banners}`, "/os/finance/budget"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Nothing here" }), path).toBeVisible();
  }
});

test("a request whose reimbursement was rejected shows the amount as claimed", async ({ page }) => {
  const turnedDown = await seedRequest(event, PEOPLE.vpEvents, "Turned down speaker gift", 150, "reimbursement_submitted", { approved: 150, actual: 163.25 });
  await rejectReimbursement(turnedDown);
  await signIn(page, PEOPLE.vpEvents);
  await page.goto("/os/finance");
  const card = page.locator(".os-fin-row", { hasText: "Turned down speaker gift" });
  await expect(card.locator(".os-fin-amount")).toHaveText(/Claimed\s*\$163\.25/);
});

test("the permissions screen shows the finance permission without controls", async ({ page }) => {
  await signIn(page, PEOPLE.admin);
  await page.goto("/os/admin/permissions");
  const row = page.getByRole("row").filter({ hasText: "finance.manage" });
  await expect(row).toContainText("Set by a database migration, not from this screen");
  await expect(row).toContainText("VP Finance");
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(row.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByLabel("Permission").locator('option[value="finance.manage"]')).toHaveCount(0);
  await expect(page.getByLabel("Permission").locator('option[value="overview.view"]')).toHaveCount(1);
});
