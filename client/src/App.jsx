import { createContext, useContext, useState } from "react";
import {
  BrowserRouter,
  Link,
  NavLink,
  Routes,
  Route,
  useNavigate,
} from "react-router-dom";
import {
  Sun,
  Moon,
  Radio,
  Trophy,
  Send,
  Activity,
  Sparkles,
} from "lucide-react";
import { useEffect } from "react";
import api, { getSession, saveSession } from "./services/api";
import useWebSocket from "./hooks/useWebSocket";

const ThemeContext = createContext(null);
const Session = createContext(null);
function Theme() {
  const { light, toggle } = useContext(ThemeContext);
  return (
    <button className="quiet" aria-label="Switch theme" onClick={toggle}>
      {light ? <Moon /> : <Sun />}
    </button>
  );
}
function useAction() {
  const [message, set] = useState(""),
    [busy, wait] = useState(false);
  async function run(fn) {
    wait(true);
    set("Working…");
    try {
      set(await fn());
    } catch (e) {
      set(
        e.response?.status === 401 && e.config?.headers?.has("Authorization")
          ? ""
          : e.response?.data?.error || "Connection failed. Please retry.",
      );
    } finally {
      wait(false);
    }
  }
  return { run, busy, feedback: <div role="status">{message}</div> };
}
function Auth({ signup }) {
  const { save } = useContext(Session),
    navigate = useNavigate();
  const { run, busy, feedback } = useAction();
  const title = signup ? "Create account" : "Log in";
  return (
    <section className="auth">
      <h1>{title}</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const body = Object.fromEntries(new FormData(e.currentTarget));
          run(async () => {
            save(
              (await api.post("/auth/" + (signup ? "signup" : "login"), body))
                .data,
            );
            navigate("/match");
            return "";
          });
        }}
      >
        {signup && (
          <label>
            Name
            <input required name="name" minLength="2" maxLength="50" />
          </label>
        )}
        <label>
          Email
          <input required type="email" name="email" />
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            required
            minLength="6"
            autoComplete={signup ? "new-password" : "current-password"}
          />
        </label>
        <button disabled={busy}>{title}</button>
        {feedback}
      </form>
      <Link to={signup ? "/login" : "/signup"}>
        {signup ? "Already registered? Log in" : "Join as a fan"}
      </Link>
    </section>
  );
}
function Board({ board }) {
  return (
    <section>
      <h2>
        <Trophy />
        Leaderboard
      </h2>
      {board.length ? (
        <table>
          <thead>
            <tr>
              {["Rank", "Fan", "Correct", "Settled", "Pts"].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {board.map((r) => (
              <tr key={r.rank}>
                <td>{r.rank}</td>
                <td>{r.name}</td>
                <td>{r.correct}</td>
                <td>{r.total}</td>
                <td>{r.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Rankings appear after the first selections settle.</p>
      )}
    </section>
  );
}
function Composer({ chat }) {
  const { session } = useContext(Session);
  const { busy, feedback, run } = useAction();
  const [value, set] = useState("");
  const key = chat ? "text" : "question";
  function submit(text) {
    run(async () => {
      const { data } = await api.post(
        "/matches/demo/" + (chat ? "chat" : "ask"),
        { [key]: text },
      );
      set("");
      return chat ? "Sent" : data.answer;
    });
  }
  return (
    <section>
      <h2>
        {chat ? <Radio /> : <Sparkles />}
        {chat ? "Fan chat" : "Ask the Match"}
      </h2>
      {chat ? (
        <div className="scroll" aria-live="polite">
          {chat.length ? (
            [...chat].reverse().map((m) => (
              <p key={m.id}>
                <strong>{m.name}</strong> {m.text}
              </p>
            ))
          ) : (
            <p>Start the conversation.</p>
          )}
        </div>
      ) : (
        <div className="row">
          {["Top scorer?", "Last over?", "Most wickets?", "Boundaries?"].map(
            (q) => (
              <button
                className="quiet"
                key={q}
                disabled={busy}
                onClick={() => submit(q)}
              >
                {q}
              </button>
            ),
          )}
        </div>
      )}
      {chat && !session ? (
        <Link to="/login">Log in to chat</Link>
      ) : (
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            submit(value);
          }}
        >
          <input
            required
            aria-label={key}
            placeholder={chat ? "Write a message" : "Ask about the score"}
            maxLength={chat ? 300 : 240}
            value={value}
            onChange={(e) => set(e.target.value)}
          />
          <button disabled={busy} aria-label={chat ? "Send" : "Ask"}>
            <Send size={18} />
          </button>
        </form>
      )}
      {feedback}
    </section>
  );
}
function Picks({ s }) {
  const { session } = useContext(Session);
  const { run, busy, feedback } = useAction();
  const over = s.ended
    ? 0
    : Math.floor(s.legalBalls / 6) + Number(!!s.attempts);
  const innings = s.ended ? 3 - s.innings : s.innings;
  const cycle = s.ended && s.innings === 2 ? "cycle-" + s.seq : s.cycle;
  return (
    <section>
      <h2>Predict the over</h2>
      {over >= 20 ? (
        <p>Waiting for the next innings.</p>
      ) : (
        <>
          <p>
            Innings {innings} · Over {over + 1} · Runs including extras
          </p>
          {session ? (
            <div className="row">
              {["0-5", "6-10", "11+"].map((bucket) => (
                <button
                  disabled={busy}
                  key={bucket}
                  onClick={() =>
                    run(async () => {
                      await api.post("/matches/demo/predictions", {
                        cycle,
                        innings,
                        over,
                        bucket,
                      });
                      return "Saved " + bucket + " for over " + (over + 1);
                    })
                  }
                >
                  {bucket}
                </button>
              ))}
            </div>
          ) : (
            <Link to="/login">Log in to predict</Link>
          )}
        </>
      )}
      {feedback}
    </section>
  );
}
function Badge({ ball: b }) {
  return (
    <span
      className={"badge " + (b.wicket ? "out" : b.batterRuns >= 4 ? "big" : "")}
    >
      {b.wicket
        ? "W"
        : ({ wide: "Wd", "no-ball": "Nb", bye: "B", "leg-bye": "Lb" }[
            b.outcome
          ] ?? b.outcome)}
    </span>
  );
}
function Centre({ page }) {
  const { status, balls, score, board, chat, preview, waking } = useWebSocket();
  const s = score ?? preview;
  return (
    <>
      <div className="strip">
        <span>SIMULATED T20 · DEMO</span>
        <strong role="status" className={status === "Live" ? "" : "offline"}>
          ● {status}
        </strong>
      </div>
      {!score && (
        <p role="status">
          {waking && status !== "Reconnecting"
            ? "Waking up server... This can take about a minute."
            : status === "Reconnecting"
              ? "Match data unavailable. Retrying…"
              : "Loading latest score…"}
        </p>
      )}
      {page === "board"
        ? score && <Board board={board} />
        : s && (
            <>
              <section className="hero">
                <div>
                  <small>
                    {!score && "LAST KNOWN SCORE · "}INNINGS {s.innings} ·{" "}
                    {s.team} batting · {s.bowlingTeam} bowling{" "}
                    {s.ended ? "· COMPLETE" : ""}
                  </small>
                  <h1>
                    India <span>vs</span> Pakistan
                  </h1>
                  <div className="score" data-seq={s.seq} aria-live="polite">
                    {s.runs}/{s.wickets} <small>{s.overs} ov</small>
                  </div>
                  <p>
                    Run rate <b>{s.runRate}</b>{" "}
                    {s.target && (
                      <>
                        {" "}
                        · Target <b>{s.target}</b> · Need {s.required} · RRR{" "}
                        {s.requiredRate}
                      </>
                    )}
                  </p>
                </div>
                <div className="players">
                  {[
                    ["Striker", s.striker],
                    ["Non-striker", s.nonStriker],
                    ["Bowler", s.bowler],
                  ].map(([k, v]) => (
                    <div key={k}>
                      {k}
                      <b>{v || "—"}</b>
                    </div>
                  ))}
                </div>
                {score && (
                  <div className="row">
                    <small>RECENT</small>
                    {balls
                      .filter(
                        (b) => b.cycle === s.cycle && b.innings === s.innings,
                      )
                      .slice(-8)
                      .map((b) => (
                        <Badge key={b.seq} ball={b} />
                      ))}
                    {s.freeHit && <strong>Free hit</strong>}
                  </div>
                )}
              </section>
              {page === "home" ? (
                <Link className="cta" to="/match">
                  Open match centre →
                </Link>
              ) : (
                score && (
                  <div className="grid">
                    <div>
                      <Composer />
                      <section>
                        <h2>
                          <Activity />
                          Ball by ball
                        </h2>
                        {!balls.length && "Awaiting first delivery"}
                        {[...balls].reverse().map((b) => (
                          <div className="ball" data-seq={b.seq} key={b.seq}>
                            <small>
                              I{b.innings} · {b.over + 1}.{b.position}
                            </small>
                            <Badge ball={b} />
                            {b.commentary}
                          </div>
                        ))}
                      </section>
                    </div>
                    <aside>
                      <Picks s={s} />
                      <Board board={board} />
                      <Composer chat={chat} />
                    </aside>
                  </div>
                )
              )}
            </>
          )}
    </>
  );
}
export default function App() {
  const [light, change] = useState(localStorage.theme === "light");
  const [session, update] = useState(getSession);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    function invalidate() {
      update(null);
      setExpired(true);
    }
    window.addEventListener("fan-session-invalid", invalidate);
    const controller = new AbortController();
    if (getSession())
      api.get("/auth/me", { signal: controller.signal }).catch(() => {});
    return () => {
      controller.abort();
      window.removeEventListener("fan-session-invalid", invalidate);
    };
  }, []);
  function save(data) {
    saveSession(data);
    setExpired(false);
    update(data);
  }
  function toggle() {
    localStorage.theme = light ? "dark" : "light";
    change(!light);
  }
  return (
    <ThemeContext.Provider value={{ light, toggle }}>
      <Session.Provider value={{ session, save }}>
        <BrowserRouter>
          <div className={light ? "app light" : "app"}>
            <header>
              <nav>
                <Link className="brand" to="/">
                  <Activity />
                  Krikbuzz <strong>Live</strong>
                </Link>
                <NavLink to="/match">Match</NavLink>
                <NavLink to="/leaderboard">Leaderboard</NavLink>
                <Theme />
                {session ? (
                  <button onClick={() => save(null)}>Log out</button>
                ) : (
                  <Link className="cta" to="/login">
                    Log in
                  </Link>
                )}
              </nav>
            </header>
            <main>
              {expired && (
                <p role="alert">
                  Your session is no longer valid.{" "}
                  <Link to="/login">Log in again</Link>
                </p>
              )}
              <Routes>
                <Route path="/" element={<Centre page="home" />} />
                <Route path="/match" element={<Centre />} />
                <Route path="/leaderboard" element={<Centre page="board" />} />
                <Route path="/login" element={<Auth key="login" />} />
                <Route path="/signup" element={<Auth key="signup" signup />} />
                <Route path="*" element={<Link to="/">Return home</Link>} />
              </Routes>
            </main>
          </div>
        </BrowserRouter>
      </Session.Provider>
    </ThemeContext.Provider>
  );
}
