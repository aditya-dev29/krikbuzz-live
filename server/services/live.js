const mongoose = require("mongoose");
const { WebSocketServer } = require("ws");
const { start, deliver, currentScore, currentBall } = require("./cricket");
function model(name, fields, index) {
  const schema = new mongoose.Schema(fields, {
    versionKey: false,
    strict: false,
  });
  if (index) schema.index(index, { unique: true });
  return mongoose.model(name, schema);
}
const Match = model("Match", {
  _id: String,
  state: Object,
  due: Number,
  revision: Number,
});
const Ball = model(
  "Ball",
  { matchId: String, seq: Number, cycle: { type: String, index: true } },
  { matchId: 1, seq: 1 },
);
const Chat = model("Chat", { timestamp: { type: Number, index: true } });
const Prediction = model(
  "Prediction",
  { points: { type: Number, index: true } },
  { user: 1, matchId: 1, cycle: 1, innings: 1, over: 1 },
);
const read = async () =>
  currentScore((await Match.findById("demo").lean()).state);
const balls = (since, end = Number.MAX_SAFE_INTEGER) =>
  Ball.find({ matchId: "demo", seq: { $gt: since, $lte: end } }, "-_id")
    .sort({ seq: 1 })
    .lean()
    .transform((rows) => rows.map(currentBall));

// Each committed ball contains its atomic scoreboard. Read one indexed tail
// instead of making two sequential round trips for state and history.
async function snapshot() {
  const tail = await Ball.find({ matchId: "demo" }, "-_id")
    .sort({ seq: -1 })
    .limit(30)
    .lean();
  if (!tail.length) {
    const state = await read();
    // The very first delivery may have committed between these two reads.
    if (state.seq) {
      const recent = await balls(Math.max(0, state.seq - 30), state.seq);
      return {
        scoreboard: state,
        recent: recent.filter(
          (b) => b.cycle === state.cycle && b.innings === state.innings,
        ),
      };
    }
    return { scoreboard: state, recent: [] };
  }
  const scoreboard = currentScore(tail[0].scoreboard);
  const recent = tail
    .filter(
      (b) => b.cycle === scoreboard.cycle && b.innings === scoreboard.innings,
    )
    .reverse()
    .map(currentBall);
  return { scoreboard, recent };
}
let hub,
  busy = false,
  timer;
function publish(event) {
  const data = JSON.stringify(event);
  for (const ws of hub?.clients || []) {
    if (event.type === "ball") ws.pushBall?.(event.seq, data);
    else ws.output?.(data);
  }
}
function attach(server) {
  hub = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });
  hub.on("connection", async (ws, req) => {
    ws.on("error", () => ws.terminate());
    try {
      const q = new URL(req.url, "http://localhost").searchParams;
      const raw = q.get("since") ?? "0";
      const bootstrap = raw === "latest";
      let last = bootstrap ? 0 : Number(raw),
        pending = [];
      if (
        q.get("matchId") !== "demo" ||
        (!bootstrap && !/^\d+$/.test(raw)) ||
        !Number.isSafeInteger(last)
      )
        return ws.close(1008);
      ws.alive = true;
      ws.on("pong", () => (ws.alive = true));
      ws.output = (data) => {
        if (ws.readyState !== 1) return;
        if (ws.bufferedAmount > 512 * 1024) return ws.terminate();
        ws.send(data);
      };
      function send(seq, data) {
        if (seq <= last) return;
        if (seq !== last + 1) return ws.terminate();
        ws.output(data);
        last = seq;
      }
      ws.pushBall = (seq, data) => {
        if (!pending) return send(seq, data);
        if (pending.length >= 128) return ws.terminate();
        pending.push([seq, data]);
      };
      if (bootstrap) {
        const initial = await snapshot();
        last = initial.scoreboard.seq;
        ws.output(
          JSON.stringify({ type: "snapshot", matchId: "demo", ...initial }),
        );
      }
      const high = bootstrap ? last : (await read()).seq;
      if (last > high) return ws.close(1008);
      while (last < high && ws.readyState === 1) {
        const batch = await balls(last, high).limit(64);
        if (!batch.length) return ws.terminate();
        for (const ball of batch) send(ball.seq, JSON.stringify(packet(ball)));
      }
      for (const item of pending) send(...item);
      pending = null;
      if (q.get("ready") === "1")
        ws.output(
          JSON.stringify({ type: "ready", matchId: "demo", seq: last }),
        );
    } catch {
      ws.terminate();
    }
  });
  const ping = setInterval(() => {
    for (const ws of hub.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 25000);
  return () => {
    clearInterval(ping);
    for (const ws of hub.clients) ws.terminate();
    hub.close();
  };
}
function packet(ball) {
  return {
    type: "ball",
    matchId: "demo",
    seq: ball.seq,
    ball,
    scoreboard: ball.scoreboard,
  };
}
async function init() {
  await Match.updateOne(
    { _id: "demo" },
    { $setOnInsert: { state: start(), due: 0, revision: 0 } },
    { upsert: true },
  );
}
async function tick(after = () => {}) {
  if (busy) return;
  busy = true;
  try {
    const ball = await mongoose.connection.transaction(async (session) => {
      const doc = await Match.findOneAndUpdate(
        { _id: "demo", due: { $lte: Date.now() } },
        { $set: { due: Date.now() + 2500 } },
        { session },
      ).lean();
      if (!doc) return null;
      const b = deliver(doc.state);
      await Ball.create([b], { session });
      await Match.updateOne(
        { _id: "demo" },
        { $set: { state: b.scoreboard } },
        { session },
      );
      return b;
    });
    if (ball) {
      publish(packet(ball));
      after(ball);
    }
    return ball;
  } finally {
    busy = false;
  }
}
function run(after) {
  let stopped = false;
  async function step() {
    let delay = 500;
    try {
      const ball = await tick(after);
      if (ball) delay = Math.max(1, ball.timestamp + 2500 - Date.now());
      else {
        const doc = await Match.findById("demo", "due").lean();
        delay = Math.max(50, Math.min(2500, doc.due - Date.now()));
      }
    } catch {
      console.warn("Delivery deferred");
    }
    if (!stopped) timer = setTimeout(step, delay);
  }
  step();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
module.exports = {
  Match,
  Ball,
  Chat,
  Prediction,
  read,
  snapshot,
  balls,
  publish,
  attach,
  init,
  tick,
  run,
};
