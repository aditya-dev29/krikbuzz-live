const WS = require("ws");
async function run() {
  const base = process.argv[2] || "http://127.0.0.1:5055";
  const [
    {
      scoreboard: { seq },
    },
  ] = await (await fetch(base + "/api/matches")).json();
  const times = [];
  let connected = 0,
    missing = 0,
    duplicates = 0,
    reversed = 0,
    replayed = 0;
  const clients = Array.from(
    { length: 50 },
    (_, i) =>
      new Promise((resolve, reject) => {
        let last = seq,
          back = false;
        function open() {
          const ws = new WS(
            base.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + last,
          );
          ws.on("open", () => connected++);
          ws.on("error", reject);
          ws.on("message", (data) => {
            const e = JSON.parse(data);
            if (e.type !== "ball") return;
            if (e.seq === last) duplicates++;
            if (e.seq < last) reversed++;
            if (e.seq > last + 1) missing += e.seq - last - 1;
            last = e.seq;
            if (i || !back) times.push(Date.now() - e.ball.timestamp);
            else if (last === seq + 3) replayed++;
            if (!i && !back && last === seq + 2) {
              back = true;
              ws.close();
              setTimeout(open, 5500);
            } else if (last >= seq + 6) {
              ws.close();
              resolve();
            }
          });
        }
        open();
      }),
  );
  await Promise.all(clients);
  times.sort((a, b) => a - b);
  const max = times.at(-1);
  console.log({
    connected,
    missing,
    duplicates,
    reversed,
    replayed,
    samples: times.length,
    p95: times[Math.ceil(0.95 * times.length) - 1],
    max,
  });
  process.exitCode = Number(
    !!(
      missing ||
      duplicates ||
      reversed ||
      replayed !== 1 ||
      max >= 1000 ||
      connected !== 51
    ),
  );
}
const timeout = setTimeout(() => {
  console.error("Load test timed out");
  process.exit(1);
}, 35000);
run()
  .then(() => clearTimeout(timeout))
  .catch(() => {
    console.error("Load test connection failed");
    process.exit(1);
  });
