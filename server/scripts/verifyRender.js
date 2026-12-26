// Read-only smoke checks. Use public origins, never credentials or a database URI.
const assert = require("node:assert/strict");
const WebSocket = require("ws");
function origin(value) {
  const url = new URL(value);
  assert.equal(url.origin, value);
  assert.equal(url.protocol, "https:");
  return url.origin;
}
async function run(site, api) {
  assert.notEqual(site, api);
  const socket = api.replace(/^http/, "ws");
  async function get(url, options = {}) {
    const r = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      ...options,
    });
    assert(r.ok);
    return r;
  }
  const html = await (await get(site + "/")).text();
  assert.equal(await (await get(site + "/match")).text(), html);
  const script = html.match(/<script[^>]*src="([^"]+\.js)"/)?.[1];
  assert(script);
  const bundle = new URL(script, site);
  assert.equal(bundle.origin, site);
  const source = await (await get(bundle)).text();
  assert(source.includes(api) && source.includes(socket));
  console.log("PASS frontend, dashboard rewrite and API origins");
  const health = await get(api + "/api/health", { headers: { Origin: site } });
  assert.deepEqual(await health.json(), { status: "ok" });
  assert.equal(health.headers.get("access-control-allow-origin"), site);
  const preflight = await get(api + "/api/matches/demo/chat", {
    method: "OPTIONS",
    headers: {
      Origin: site,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  });
  assert.equal(preflight.headers.get("access-control-allow-origin"), site);
  assert.match(
    preflight.headers.get("access-control-allow-headers") || "",
    /authorization/i,
  );
  console.log("PASS health and CORS");
  const [match] = await (await get(api + "/api/matches")).json();
  assert.equal(match.id, "demo");
  const since = match.scoreboard.seq;
  assert(Number.isSafeInteger(since));
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(socket + "/ws?matchId=demo&since=" + since, {
      origin: site,
    });
    const timeout = setTimeout(() => finish(new Error()), 15000);
    let last = since;
    function finish(error) {
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve();
      ws.terminate();
    }
    ws.on("error", finish);
    ws.on("close", () => {
      if (last < since + 2) finish(new Error());
    });
    ws.on("message", (data) => {
      try {
        const event = JSON.parse(data);
        if (event.type !== "ball") return;
        assert.equal(event.seq, last + 1);
        assert(event.ball.commentary);
        last = event.seq;
        if (last === since + 2) finish();
      } catch (e) {
        finish(e);
      }
    });
  });
  console.log("PASS two contiguous WebSocket deliveries with commentary");
}
if (require.main === module) {
  Promise.resolve()
    .then(() => run(origin(process.argv[2]), origin(process.argv[3])))
    .catch(() => {
      console.error(
        "Verification failed. Check the first missing PASS stage and provide bare HTTPS origins, frontend first.",
      );
      process.exitCode = 1;
    });
}
module.exports = run;
