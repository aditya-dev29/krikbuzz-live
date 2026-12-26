const http = require("node:http");
const WS = require("ws");
const { once } = require("node:events");
const request = require("supertest");
const app = require("../server");
const db = require("./db");
const live = require("../services/live");
const { start, deliver } = require("../services/cricket");
const { settle } = require("../routes/matches");
let server, close;
beforeAll(async () => {
  await db.connectTestDatabase();
  await db.clearTestDatabase();
  await live.init();
  server = http.createServer(app);
  close = live.attach(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
});
afterAll(async () => {
  close();
  server.close();
  await db.closeTestDatabase();
});
test("batched replay across cycles, followed by live chat", async () => {
  let state = start();
  const history = [];
  for (let i = 0; i < 145; i++) {
    const b = deliver(
      state,
      state.innings === 1 && !state.ended ? "caught" : "wide",
    );
    history.push(b);
    state = b.scoreboard;
  }
  const old = history[1];
  const legacy = JSON.parse(
    JSON.stringify(old)
      .replaceAll("Pakistan", "Harbour")
      .replaceAll("India", "Summit"),
  );
  delete legacy.scoreboard.bowlingTeam;
  expect(deliver(legacy.scoreboard, 1)).toEqual(
    expect.objectContaining({
      batter: old.scoreboard.striker,
      bowler: old.scoreboard.bowler,
      seq: 3,
    }),
  );
  await live.Ball.insertMany(history.map((b) => (b === old ? legacy : b)));
  await live.Match.updateOne({ _id: "demo" }, { state });
  const snapshot = await request(app).get("/api/matches").expect(200);
  expect(snapshot.body[0].teams).toEqual(["Pakistan", "India"]);
  const { scoreboard, recent } = snapshot.body[0];
  expect(scoreboard).toEqual(state);
  expect(recent.at(-1).seq).toBe(state.seq);
  expect(
    recent.every(
      (b) =>
        b.matchId === "demo" &&
        b.innings === state.innings &&
        b.cycle === state.cycle,
    ),
  ).toBe(true);
  const bootstrap = new WS(
    "ws://127.0.0.1:" +
      server.address().port +
      "/ws?matchId=demo&since=latest&ready=1",
  );
  try {
    const messages = [];
    await new Promise((resolve, reject) => {
      bootstrap.on("error", reject);
      bootstrap.on("message", (buf) => {
        messages.push(JSON.parse(buf));
        if (messages.length === 2) resolve();
      });
    });
    expect(messages).toEqual([
      { type: "snapshot", matchId: "demo", scoreboard, recent },
      { type: "ready", seq: state.seq, matchId: "demo" },
    ]);
  } finally {
    bootstrap.terminate();
  }
  const stored = await request(app)
    .get("/api/matches/demo/balls?since=1")
    .expect(200);
  expect(stored.body.balls[0]).toEqual(old);
  const ws = new WS(
    "ws://127.0.0.1:" + server.address().port + "/ws?matchId=demo&since=1",
  );
  try {
    const received = [];
    let replayed;
    await new Promise((resolve, reject) => {
      ws.on("error", reject);
      ws.on("message", (buf) => {
        const event = JSON.parse(buf);
        if (event.type === "ball") received.push(event.seq);
        if (event.seq === 2) replayed = event.ball;
        if (event.seq === 145) resolve();
      });
    });
    expect(replayed).toEqual(old);
    expect(received).toEqual(history.slice(1).map((b) => b.seq));
    const signup = await request(app).post("/api/auth/signup").send({
      email: "chat@example.org",
      name: "Replay fan",
      password: crypto.randomUUID(),
    });
    const incoming = once(ws, "message");
    await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", "Bearer " + signup.body.token)
      .send({ text: "Hello" })
      .expect(200);
    const [event] = await incoming;
    expect(JSON.parse(event)).toMatchObject({
      type: "chat",
      message: { text: "Hello" },
    });
    expect(await live.Chat.countDocuments()).toBe(1);
  } finally {
    ws.terminate();
  }
});
test("accumulation across cycles and void unplayed over", async () => {
  const picks = [];
  for (const cycle of ["first", "second"]) {
    const base = {
      matchId: "demo",
      cycle,
      innings: 1,
      over: 0,
      user: "test",
      name: "Test",
      bucket: "0-5",
    };
    picks.push(base, { ...base, over: 1 });
    await live.Ball.create({
      matchId: "demo",
      seq: cycle === "first" ? 146 : 147,
      cycle,
      innings: 1,
      over: 0,
      overEnded: true,
      scoreboard: { ended: true, overRuns: 4 },
    });
  }
  await live.Prediction.insertMany(picks);
  await settle();
  await settle();
  expect(
    (await request(app).get("/api/matches/demo/leaderboard")).body[0],
  ).toMatchObject({ total: 2, points: 20, correct: 2 });
});
