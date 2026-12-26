const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

async function run() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const p = await browser.newPage();
    const url = process.argv[2] || "http://127.0.0.1:5177";
    assert.equal(new URL(url).hostname, "127.0.0.1");
    p.setDefaultTimeout(16000);
    const live = () => p.getByText("● Live", { exact: true }).waitFor();
    await p.addInitScript(() => {
      const Native = window.WebSocket;
      window.metrics = { calls: [], active: 0, max: 0 };
      window.WebSocket = class extends Native {
        constructor(...args) {
          if (!String(args[0]).includes("/ws?")) {
            super(...args);
            return;
          }
          const m = window.metrics;
          m.calls.push(performance.now());
          m.max = Math.max(m.max, ++m.active);
          if (sessionStorage.stall && m.calls.length === 1) {
            // Simulate a handshake that never returns until cancelled.
            return {
              readyState: 0,
              close() {
                this.readyState = 3;
                m.active--;
                this.onclose?.();
              },
            };
          }
          super(...args);
          this.addEventListener("close", () => m.active--);
        }
      };
    });
    let requests = 0;
    await p.route("**/api/matches", async (route) => {
      requests++;
      if (requests === 2)
        await new Promise((resolve) => setTimeout(resolve, 2700));
      await route.continue();
    });
    await p.goto(url + "/match");
    await live();
    const first = await p.locator(".score").innerText();
    assert.equal(await p.evaluate(() => window.metrics.calls.length), 1);
    await p.evaluate(() => (sessionStorage.stall = "yes"));
    await p.route("**/api/matches/demo/chat", (route) => route.abort(), {
      times: 1,
    });
    await p.reload();
    await p.getByText(/LAST KNOWN SCORE/).waitFor();
    assert.equal(await p.locator(".score").innerText(), first);
    await p.getByText(/Waking up server/).waitFor();
    assert.equal(await p.evaluate(() => window.metrics.calls.length), 1);
    await p.locator(".ball").first().waitFor();
    assert.equal(await p.getByText(/LAST KNOWN SCORE/).count(), 0);
    await p.getByText("● Connecting", { exact: true }).waitFor();
    console.log(
      "PASS refresh preview, wake message and fresh REST score during stalled socket",
    );
    await live();
    await p.waitForTimeout(1600);
    const m = await p.evaluate(() => window.metrics);
    assert.equal(m.calls.length, 2);
    assert.equal(m.max, 1);
    assert(m.calls[1] - m.calls[0] >= 10450);
    assert.equal(requests, 2);
    console.log(
      "PASS stalled handshake cancelled, one retry, no overlapping sockets, chat failure isolated",
    );
    await p.getByRole("link", { name: "Log in" }).first().click();
    await p.waitForFunction(() => window.metrics.active === 0);
    console.log("PASS socket cleanup on navigation");
    await p.evaluate(() => sessionStorage.removeItem("stall"));
    let release, firstSeq;
    const hold = new Promise((resolve) => {
      release = resolve;
    });
    await p.unroute("**/api/matches");
    await p.route("**/api/matches", async (route) => {
      const snapshot = await route.fetch();
      firstSeq = (await snapshot.json())[0].scoreboard.seq;
      await hold;
      await route.fulfill({ response: snapshot });
    });
    await p.goto(url + "/match");
    await live();
    await p.waitForFunction(() => document.querySelector(".ball"));
    const head = () =>
      p.locator(".score").getAttribute("data-seq").then(Number);
    const seq = await head();
    await p.waitForFunction(
      (n) => Number(document.querySelector(".score").dataset.seq) > n,
      seq,
    );
    const before = await head();
    assert(before > firstSeq);
    const finished = p.waitForResponse((r) => r.url().endsWith("/api/matches"));
    release();
    await (await finished).finished();
    await p.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    assert((await head()) >= before);
    assert(
      await p.evaluate(
        () =>
          document.querySelector(".score").dataset.seq ===
          document.querySelector(".ball").dataset.seq,
      ),
    );
    console.log(
      "PASS WebSocket-first hydration and delayed stale REST response",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(
    e.name,
    e.stack.split("\n").filter((line) => line.includes("startup.cjs")),
  );
  process.exitCode = 1;
});
