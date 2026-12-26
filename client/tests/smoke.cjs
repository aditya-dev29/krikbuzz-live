const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
async function run() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(10000);
    const click = (text) => p.getByText(text, { exact: true }).first().click();
    const see = (text) => p.getByText(text, { exact: true }).first().waitFor();
    await p.addInitScript(() => {
      const Original = window.WebSocket;
      window.WebSocket = class extends Original {
        constructor(...args) {
          super(...args);
          if (this.url.includes("/ws?")) window.matchSocket = this;
        }
      };
    });
    await p.goto(process.argv[2] || "http://127.0.0.1:5173");
    await see("● Live");
    await p.keyboard.press("Tab");
    assert.equal(await p.evaluate(() => document.activeElement.tagName), "A");
    await p.getByLabel("Switch theme").click();
    await p.reload();
    await p.locator(".light").waitFor();
    await click("Log in");
    await click("Join as a fan");
    const email = crypto.randomUUID() + "@example.org",
      pw = crypto.randomUUID();
    await p.getByLabel("Name", { exact: true }).fill("QA Fan");
    async function login(action) {
      await p.getByLabel("Email", { exact: true }).fill(email);
      await p.getByLabel("Password", { exact: true }).fill(pw);
      await p.getByRole("button", { name: action }).click();
      await see("Log out");
    }
    await login("Create account");
    await click("Log out");
    await click("Log in");
    await login("Log in");
    await see("● Live");
    const old = await p.locator(".score").innerText();
    await p.waitForFunction(
      (t) => document.querySelector(".score").innerText !== t,
      old,
    );
    for (const width of [375, 768, 1360]) {
      await p.setViewportSize({ width, height: 850 });
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await click("Top scorer?");
    await p
      .getByText(/— .*runs\./)
      .first()
      .waitFor();
    await p.getByLabel("text", { exact: true }).fill("Great shot!");
    await p.getByLabel("Send", { exact: true }).click();
    await see("Sent");
    if (await p.getByText("6-10", { exact: true }).count()) {
      await click("6-10");
      await p.getByText(/Saved 6-10/).waitFor();
      console.log("Selection passed");
    }
    await p.evaluate(() => {
      window.previous = window.matchSocket;
      window.previous.close();
    });
    await see("● Reconnecting");
    await p.waitForFunction(
      () =>
        window.matchSocket !== window.previous &&
        window.matchSocket.readyState === 1,
    );
    await see("● Live");
    console.log("UI checks passed");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(
    e.name,
    e.stack
      .split("\n")
      .filter((x) => x.includes("smoke.cjs"))
      .join(" "),
  );
  process.exitCode = 1;
});
