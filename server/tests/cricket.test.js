const { start, next, deliver } = require("../services/cricket");
test("illegal extras, free hit and rotation", () => {
  let s = start();
  for (const x of ["no-ball", "wide"]) s = deliver(s, x).scoreboard;
  expect(s).toMatchObject({
    legalBalls: 0,
    freeHit: true,
    runs: 2,
    runRate: 0,
    striker: "Pakistan 1",
  });
  expect(deliver(s, "caught").wicket).toBeNull();
  expect(deliver(s, "run-out").bowlerWicket).toBe(false);
  expect(deliver(s, "bye").scoreboard.striker).toBe("Pakistan 2");
});
test("overs and chase", () => {
  let s = start();
  for (let i = 0; i < 120; i++) {
    s = deliver(s, 0).scoreboard;
    if (i === 5)
      expect(s).toMatchObject({
        overs: "1.0",
        striker: "Pakistan 2",
        bowler: "India 8",
      });
  }
  expect(next(s).target).toBe(1);
  const end = deliver(s, "wide").scoreboard;
  expect(end.ended).toBe(true);
  expect(next(end).cycle).not.toBe(s.cycle);
  expect(next(end).seq).toBe(121);
});
test("all out", () => {
  let s = start();
  for (let i = 0; i < 10; i++) s = deliver(s, "bowled").scoreboard;
  expect(next(s).innings).toBe(2);
});
