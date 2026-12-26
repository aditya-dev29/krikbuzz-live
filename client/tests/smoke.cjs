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
          if (
            window.blockUntil > Date.now() &&
            String(args[0]).includes("/ws?")
          )
            throw new Error("Test outage");
          super(...args);
          if (this.url.includes("/ws?")) window.matchSocket = this;
        }
      };
    });
    await p.route(
      "**/api/matches",
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 500));
        await route.abort();
      },
      { times: 1 },
    );
    await p.goto(process.argv[2] || "http://127.0.0.1:5173");
    await see("Loading latest score…");
    await see("Match data unavailable. Retrying…");
    await see("● Live");
    await p.getByRole("heading", { name: "India vs Pakistan" }).waitFor();
    await see("SIMULATED T20 · DEMO");
    await p
      .getByText(
        /Pakistan batting · India bowling|India batting · Pakistan bowling/,
      )
      .waitFor();
    await p.keyboard.press("Tab");
    assert.equal(await p.evaluate(() => document.activeElement.tagName), "A");
    await p.getByLabel("Switch theme").click();
    await p.reload();
    await p.locator(".light").waitFor();
    await p.getByLabel("Switch theme").click();
    await p.reload();
    await p.locator(".app:not(.light)").waitFor();
    assert.equal(await p.evaluate(() => localStorage.theme), "dark");
    await click("Open match centre →");
    await click("Log in to chat");
    await click("Join as a fan");
    await click("Already registered? Log in");
    await click("Match");
    if (await p.getByText("Log in to predict").count())
      await click("Log in to predict");
    await p.locator(".brand").click();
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
    assert(await p.evaluate(() => sessionStorage.getItem("fan") === null));
    await click("Log in");
    await p.getByLabel("Email", { exact: true }).fill(email);
    await p.getByLabel("Password", { exact: true }).fill(crypto.randomUUID());
    await p.getByRole("button", { name: "Log in" }).click();
    await see("Invalid email or password");
    await login("Log in");
    await see("● Live");
    // Exercise a rejected stored session without printing any credentials.
    await p.evaluate(() =>
      sessionStorage.setItem(
        "fan",
        JSON.stringify({ user: {}, token: "invalid" }),
      ),
    );
    await p.getByLabel("text", { exact: true }).fill("Rejected session test");
    await p.getByLabel("Send", { exact: true }).click();
    await see("Log in again");
    assert(await p.evaluate(() => sessionStorage.getItem("fan") === null));
    await click("Log in again");
    await login("Log in");
    await p.reload();
    await see("Log out");
    await see("● Live");
    const sent = new Set();
    p.on("request", (req) => {
      if (
        req.method() === "POST" &&
        /\/(chat|predictions)$/.test(req.url()) &&
        /^Bearer \S+$/.test(req.headers().authorization || "")
      ) {
        sent.add(req.url().split("/").pop());
      }
    });
    const old = await p.locator(".score").innerText();
    await p.waitForFunction(
      (t) => document.querySelector(".score").innerText !== t,
      old,
    );
    for (const width of [320, 375, 768, 1360]) {
      await p.setViewportSize({ width, height: 850 });
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    for (const label of [
      "Top scorer?",
      "Last over?",
      "Most wickets?",
      "Boundaries?",
    ]) {
      const response = p.waitForResponse(
        (r) => r.url().endsWith("/demo/ask") && r.request().method() === "POST",
      );
      await click(label);
      const { answer } = await (await response).json();
      await see(answer);
      assert(!answer.includes("only answer"));
    }
    await p.getByLabel("question", { exact: true }).fill("Who won last year?");
    await p.getByLabel("Ask", { exact: true }).click();
    await p.getByText(/only answer supported/).waitFor();
    const lines = await p.locator(".ball").allTextContents();
    assert(
      lines.length > 0 &&
        lines.every((text) => / (to|faces) .* — .+\./.test(text)),
    );
    await p.getByLabel("text", { exact: true }).fill("Great shot!");
    await p.getByLabel("Send", { exact: true }).click();
    await see("Sent");
    await p.getByText("6-10", { exact: true }).waitFor({ timeout: 45000 });
    {
      await click("6-10");
      await p.getByText(/Saved 6-10/).waitFor();
      for (const bucket of ["0-5", "11+"]) {
        const response = p.waitForResponse(
          (r) =>
            r.url().endsWith("/predictions") && r.request().method() === "POST",
        );
        await click(bucket);
        assert([200, 409].includes((await response).status()));
      }
      console.log("Selection passed");
    }
    assert(sent.has("predictions") && sent.has("chat"));
    const before = await p.evaluate(() => {
      window.blockUntil = Date.now() + 3500;
      window.previous = window.matchSocket;
      window.previous.close();
      return Number(document.querySelector(".ball").dataset.seq);
    });
    await see("● Reconnecting");
    await p.waitForFunction(
      () =>
        window.matchSocket !== window.previous &&
        window.matchSocket.readyState === 1,
    );
    await see("● Live");
    await p.waitForFunction(
      (n) => Number(document.querySelector(".ball").dataset.seq) > n,
      before,
    );
    const feed = await p
      .locator(".ball")
      .evaluateAll((rows) => rows.map((r) => Number(r.dataset.seq)));
    assert(
      feed.includes(before) &&
        feed.every((n, i) => !i || n === feed[i - 1] - 1),
    );
    await click("Leaderboard");
    await p.getByRole("heading", { name: "Leaderboard" }).waitFor();
    await p.goto(new URL("/unknown", p.url()).href);
    await click("Return home");
    await see("Open match centre →");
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
