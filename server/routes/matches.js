const router = require("express").Router();
const mongoose = require("mongoose");
const auth = require("../middleware/authMiddleware");
const admin = require("../middleware/adminMiddleware");
const { eligible, teams, currentBall } = require("../services/cricket");
const { fact, abusive, choose } = require("../services/facts");
const {
  Prediction,
  Chat,
  Match,
  Ball,
  read,
  balls,
  publish,
  tick,
} = require("../services/live");
const buckets = ["0-5", "6-10", "11+"];
const points = (bucket, runs) =>
  [10, 3, 0][
    Math.abs(buckets.indexOf(bucket) - (runs <= 5 ? 0 : runs <= 10 ? 1 : 2))
  ];
const fail = (res, status, error) => res.status(status).json({ error });
function limit(max, ms, key = (req) => req.ip) {
  const windows = new Map();
  setInterval(() => {
    for (const [k, v] of windows)
      if (Date.now() - v.at(-1) >= ms) windows.delete(k);
  }, ms).unref();
  return (req, res, next) => {
    const now = Date.now(),
      id = key(req),
      recent = (windows.get(id) || []).filter((t) => now - t < ms);
    if (recent.length >= max)
      return fail(res, 429, "Please wait before trying again");
    windows.set(id, [...recent, now]);
    next();
  };
}
async function board() {
  const rows = await Prediction.aggregate([
    { $match: { matchId: "demo", points: { $gte: 0 } } },
    {
      $group: {
        _id: "$user",
        name: { $first: "$name" },
        points: { $sum: "$points" },
        correct: { $sum: { $cond: [{ $eq: ["$points", 10] }, 1, 0] } },
        total: { $sum: 1 },
      },
    },
    { $sort: { points: -1, correct: -1, _id: 1 } },
  ]);
  return rows.map(({ _id, ...row }, i) => ({ ...row, rank: i + 1 }));
}
async function settle() {
  let changed = false;
  for await (const p of Prediction.find({ points: null }).lean().cursor()) {
    const { matchId, cycle, innings, over } = p;
    const end = await Ball.findOne({
      matchId,
      cycle,
      innings,
      over,
      overEnded: true,
    }).lean();
    if (!end) {
      // Only void an over once the same innings has definitively closed earlier.
      const closed = await Ball.exists({
        matchId,
        cycle,
        innings,
        over: { $lt: over },
        "scoreboard.ended": true,
      });
      if (!closed) continue;
    }
    const result = await Prediction.updateOne(
      { _id: p._id, points: null },
      {
        $set: { points: end ? points(p.bucket, end.scoreboard.overRuns) : -1 },
      },
    );
    changed ||= !!result.modifiedCount;
  }
  if (changed) publish({ type: "leaderboard", leaderboard: await board() });
}
async function enhance(b) {
  const line = await choose("Select lively cricket commentary", [
    b.commentary,
    b.batter + " faces " + b.bowler + " — " + b.commentary.split(" — ")[1],
  ]);
  if (line === b.commentary) return;
  await Ball.updateOne(
    { matchId: "demo", seq: b.seq },
    { $set: { commentary: line } },
  );
  publish({ type: "commentary", seq: b.seq, commentary: line });
}
const queue = [];
let draining = false;
async function drain() {
  if (draining) return;
  draining = true;
  try {
    while (queue.length) await enhance(queue.shift()).catch(() => {});
  } finally {
    draining = false;
  }
}
function after(b) {
  if (b.overEnded) settle().catch(() => console.warn("Settlement deferred"));
  if (process.env.GROQ_API_KEY && queue.length < 8) {
    queue.push(b);
    void drain();
  }
}
const history = () =>
  Chat.find({}, "-_id").sort({ timestamp: -1 }).limit(40).lean();
router.get("/", async (req, res) => {
  const state = await read();
  res.json([
    {
      id: "demo",
      teams,
      scoreboard: state,
      eligible: eligible(state),
      recent: await balls(Math.max(0, state.seq - 30), state.seq),
    },
  ]);
});
router.get("/demo/balls", async (req, res) => {
  const raw = req.query.since ?? "0";
  if (
    typeof raw !== "string" ||
    !/^\d+$/.test(raw) ||
    !Number.isSafeInteger(+raw)
  )
    return fail(res, 400, "Invalid sequence");
  res.json({ balls: await balls(+raw) });
});
router.get("/demo/leaderboard", async (req, res) => res.json(await board()));
router.get("/demo/chat", async (req, res) =>
  res.json((await history()).reverse()),
);
router.post(
  "/demo/chat",
  auth,
  limit(5, 10000, (r) => r.user.id),
  async (req, res) => {
    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim() || text.length > 300)
      return fail(res, 400, "Enter 1–300 characters");
    if (await abusive(text))
      return fail(res, 422, "Please keep chat respectful");
    const message = {
      id: crypto.randomUUID(),
      user: req.user.id,
      name: req.user.name,
      text: text.trim(),
      timestamp: Date.now(),
    };
    await Chat.create(message);
    publish({ type: "chat", message });
    res.json(message);
  },
);
router.post("/demo/predictions", auth, async (req, res) => {
  const { cycle, innings, over, bucket } = req.body || {};
  if (
    ![1, 2].includes(innings) ||
    !Number.isInteger(over) ||
    over < 0 ||
    over >= 20 ||
    !buckets.includes(bucket)
  )
    return fail(res, 400, "Invalid selection");
  if (req.user.role !== "fan") return fail(res, 403, "Fans only");
  try {
    const result = await mongoose.connection.transaction(async (session) => {
      const doc = await Match.findOneAndUpdate(
        { _id: "demo" },
        { $inc: { revision: 1 } },
        { session },
      ).lean();
      const open = eligible(doc.state);
      if (
        !open ||
        innings !== open.innings ||
        over !== open.over ||
        (cycle !== undefined && cycle !== open.cycle)
      )
        return null;
      const pick = {
        ...open,
        bucket,
        matchId: "demo",
        user: req.user.id,
        name: req.user.name,
      };
      await Prediction.create([pick], { session });
      return pick;
    });
    if (result) return res.json(result);
  } catch (e) {
    if (e.code !== 11000) throw e;
  }
  fail(res, 409, "Over locked or already selected");
});
router.post("/demo/ask", limit(40, 60000), async (req, res) => {
  const q = req.body?.question;
  if (typeof q !== "string" || !q.trim() || q.length > 240)
    return fail(res, 400, "Enter a short question");
  const s = await read();
  const line = fact(
    q,
    s,
    await Ball.find({ cycle: s.cycle, seq: { $lte: s.seq } })
      .sort({ seq: 1 })
      .lean()
      .transform((rows) => rows.map(currentBall)),
  );
  res.json({
    answer: await choose("Select a concise answer", [
      line,
      "Demo match — " + line,
    ]),
  });
});
router.post("/demo/simulate", auth, admin, async (req, res) =>
  res.json({ advanced: !!(await tick(after)) }),
);
module.exports = { router, limit, after, settle, points };
