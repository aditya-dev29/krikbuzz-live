const { start, deliver } = require("../services/cricket");
const { Match, Ball, init, read, snapshot } = require("../services/live");
const db = require("./db");
beforeAll(async () => {
  await db.connectTestDatabase();
  await db.clearTestDatabase();
  await init();
});
afterAll(db.closeTestDatabase);

test("stored totals match the feed after wides, no-balls, wickets and 120 legal balls", async () => {
  let state = start();
  const rows = [];
  const outcomes = [
    "wide",
    "no-ball",
    "bowled",
    "leg-bye",
    1,
    "run-out",
    "caught",
    "bye",
    6,
    4,
  ];
  while (!state.ended) {
    const b = deliver(state, outcomes[rows.length] ?? 1);
    rows.push(b);
    state = b.scoreboard;
  }
  await Ball.insertMany(rows);
  await Match.updateOne({ _id: "demo" }, { state });
  const stored = await Ball.find({ matchId: "demo" }).sort({ seq: 1 }).lean();
  let runs = 0,
    legal = 0,
    wickets = 0,
    extras = 0;
  for (const [i, b] of stored.entries()) {
    expect(b.over).toBe(Math.floor(legal / 6));
    expect(b.position).toBe((legal % 6) + 1);
    legal += Number(!["wide", "no-ball"].includes(b.outcome));
    wickets += Number(Boolean(b.wicket));
    extras += b.extras;
    runs += b.batterRuns + b.extras;
    expect(b.seq).toBe(i + 1);
    expect(b.scoreboard).toMatchObject({
      seq: b.seq,
      legalBalls: legal,
      runs,
      wickets,
      overs: Math.floor(legal / 6) + "." + (legal % 6),
      runRate: legal ? +((6 * runs) / legal).toFixed(2) : 0,
    });
  }
  expect({ legal, extras, wickets }).toEqual({
    legal: 120,
    extras: 4,
    wickets: 2,
  });
  const result = await snapshot();
  expect(result.scoreboard).toEqual(await read());
  expect(result.recent.at(-1).scoreboard).toEqual(result.scoreboard);
  const chase = deliver(state, "wide");
  await Ball.create(chase);
  await Match.updateOne({ _id: "demo" }, { state: chase.scoreboard });
  expect(await snapshot()).toEqual({
    scoreboard: chase.scoreboard,
    recent: [chase],
  });
});
