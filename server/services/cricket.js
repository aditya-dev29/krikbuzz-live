const { randomUUID } = require("node:crypto");
const teams = ["Pakistan", "India"];
// Preserve identifiers, scores and replay cursors in pre-rename matches.
function rename(label) {
  return (
    label?.replace(/\b(Harbour|Summit)\b/g, (name) =>
      name === "Harbour" ? teams[0] : teams[1],
    ) ?? label
  );
}
function currentScore(s) {
  if (
    !s ||
    (s.bowlingTeam === teams[2 - s.innings] && s.team === teams[s.innings - 1])
  )
    return s;
  return {
    ...s,
    team: teams[s.innings - 1],
    bowlingTeam: teams[2 - s.innings],
    striker: rename(s.striker),
    nonStriker: rename(s.nonStriker),
    bowler: rename(s.bowler),
  };
}
function currentBall(b) {
  const scoreboard = currentScore(b.scoreboard);
  if (scoreboard === b.scoreboard) return b;
  return {
    ...b,
    scoreboard,
    batter: rename(b.batter),
    bowler: rename(b.bowler),
    commentary: rename(b.commentary),
  };
}
const attack = (innings, over) => teams[2 - innings] + " " + (7 + (over % 5));
function start(seq = 0, cycle = randomUUID(), target = null) {
  const innings = target === null ? 1 : 2,
    team = teams[innings - 1];
  return {
    matchId: "demo",
    team,
    bowlingTeam: teams[2 - innings],
    cycle,
    seq,
    innings,
    target,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: "0.0",
    runRate: 0,
    required: target,
    requiredRate: target === null ? null : target / 20,
    striker: team + " 1",
    nonStriker: team + " 2",
    bowler: attack(innings, 0),
    freeHit: false,
    overRuns: 0,
    attempts: 0,
    ended: false,
  };
}
function next(s) {
  if (!s.ended) return currentScore(s);
  return s.innings === 1
    ? start(s.seq, s.cycle, s.runs + 1)
    : start(s.seq, "cycle-" + s.seq);
}
const outcomes = [
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  1,
  1,
  2,
  2,
  3,
  4,
  4,
  6,
  "wide",
  "no-ball",
  "bye",
  "leg-bye",
  "caught",
  "bowled",
  "run-out",
];
function deliver(
  state,
  outcome = outcomes[Math.floor(Math.random() * outcomes.length)],
) {
  const s = { ...next(state) };
  const { cycle, innings, striker: batter, bowler, legalBalls, freeHit } = s;
  const over = Math.floor(legalBalls / 6);
  if (freeHit && ["caught", "bowled"].includes(outcome)) outcome = 0;
  const legal = !["wide", "no-ball"].includes(outcome);
  const wicket = ["caught", "bowled", "run-out"].includes(outcome)
    ? outcome
    : null;
  const batterRuns = typeof outcome === "number" ? outcome : 0;
  const extras = typeof outcome === "string" && !wicket ? 1 : 0;
  const runs = batterRuns + extras;
  const swap = () => {
    [s.striker, s.nonStriker] = [s.nonStriker, s.striker];
  };
  if (!s.attempts) s.overRuns = 0;
  s.attempts++;
  s.seq++;
  s.runs += runs;
  s.overRuns += runs;
  if (legal) s.legalBalls++;
  s.freeHit = outcome === "no-ball" || (!legal && freeHit);
  if (wicket)
    s.striker = ++s.wickets === 10 ? null : s.team + " " + (s.wickets + 2);
  if (legal && runs % 2) swap();
  const n = s.legalBalls;
  s.ended =
    n === 120 || s.wickets === 10 || (innings === 2 && s.runs >= s.target);
  const complete = legal && n % 6 === 0;
  if (complete && !s.ended) {
    swap();
    s.bowler = attack(innings, over + 1);
    s.attempts = 0;
  }
  s.overs = Math.floor(n / 6) + "." + (n % 6);
  s.runRate = n ? +((6 * s.runs) / n).toFixed(2) : 0;
  if (innings === 2) {
    s.required = Math.max(0, s.target - s.runs);
    s.requiredRate = s.ended ? 0 : +((6 * s.required) / (120 - n)).toFixed(2);
  }
  const commentary =
    bowler +
    " to " +
    batter +
    " — " +
    (outcome === 0
      ? "dot ball"
      : batterRuns
        ? runs + (runs === 1 ? " run" : " runs")
        : outcome) +
    ".";
  return {
    matchId: "demo",
    cycle,
    innings,
    seq: s.seq,
    over,
    position: (legalBalls % 6) + 1,
    outcome,
    batterRuns,
    extras,
    runs,
    legal,
    wicket,
    bowlerWicket: !!wicket && wicket !== "run-out",
    batter,
    bowler,
    freeHit,
    timestamp: Date.now(),
    scoreboard: s,
    overEnded: complete || s.ended,
    commentary,
  };
}
function eligible(state) {
  const s = next(state),
    over = Math.floor(s.legalBalls / 6) + Number(!!s.attempts);
  return over < 20 ? { cycle: s.cycle, innings: s.innings, over } : null;
}
module.exports = {
  deliver,
  start,
  next,
  eligible,
  teams,
  currentScore,
  currentBall,
};
