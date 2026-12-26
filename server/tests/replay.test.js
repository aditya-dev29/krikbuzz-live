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
  await live.Ball.insertMany(history);
  await live.Match.updateOne({ _id: "demo" }, { state });
  const ws = new WS(
    "ws://127.0.0.1:" + server.address().port + "/ws?matchId=demo&since=1",
  );
  try {
    const received = [];
    await new Promise((resolve, reject) => {
      ws.on("error", reject);
      ws.on("message", (buf) => {
        const event = JSON.parse(buf);
        if (event.type === "ball") received.push(event.seq);
        if (event.seq === 145) resolve();
      });
    });
    expect(received).toEqual(history.slice(1).map((b) => b.seq));
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({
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
