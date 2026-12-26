import { useEffect, useState } from "react";
import api from "../services/api";

const cacheKey = "demo-score:v2:" + api.defaults.baseURL;
function readPreview() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(cacheKey));
    if (saved?.score?.matchId === "demo" && Date.now() - saved.time < 3600000)
      return saved.score;
  } catch {
    // The REST snapshot still works when browser storage is unavailable.
  }
  return null;
}

function sameInnings(b, s) {
  return (
    b.matchId === s.matchId && b.cycle === s.cycle && b.innings === s.innings
  );
}

export default function useWebSocket() {
  const [{ score, balls }, setMatch] = useState({ score: null, balls: [] });
  const [status, setStatus] = useState("Connecting");
  const [chat, setChat] = useState([]);
  const [board, setBoard] = useState([]);
  const [preview] = useState(readPreview);
  const [waking, setWaking] = useState(false);

  useEffect(() => {
    if (!score) return;
    try {
      sessionStorage.setItem(
        cacheKey,
        JSON.stringify({ score, time: Date.now() }),
      );
    } catch {
      // A cached preview is optional and never sets the replay cursor.
    }
  }, [score]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let socket, retryTimer, handshakeTimer, restTimer;
    const historyTimers = [];
    let last = 0,
      attempt = 0,
      initialized = false,
      revision = 0;
    const wakeTimer = setTimeout(() => setWaking(true), 2000);

    function retry() {
      if (signal.aborted) return;
      setStatus("Reconnecting");
      clearTimeout(retryTimer);
      const delay = Math.min(15000, 500 * 2 ** attempt++);
      retryTimer = setTimeout(connect, delay + Math.random() * 400);
    }

    async function history(ws, key, tries = 0) {
      const rev = revision;
      try {
        const { data } = await api.get("/matches/demo/" + key, { signal });
        if (signal.aborted || socket !== ws) return;
        if (key === "chat") {
          setChat((old) =>
            [...new Map([...data, ...old].map((m) => [m.id, m])).values()]
              .sort((a, b) => a.timestamp - b.timestamp)
              .slice(-40),
          );
        } else if (rev === revision) setBoard(data);
      } catch {
        if (signal.aborted || socket !== ws || tries >= 3) return;
        const timer = setTimeout(
          () => {
            if (socket === ws && !signal.aborted) history(ws, key, tries + 1);
          },
          1000 * 2 ** tries,
        );
        historyTimers.push(timer);
      }
    }

    // The cache is display-only. Only committed snapshots can set the cursor.
    function hydrate({ scoreboard, recent }) {
      if (
        scoreboard?.matchId !== "demo" ||
        !Number.isSafeInteger(scoreboard.seq) ||
        !Array.isArray(recent)
      )
        return false;
      if (initialized && scoreboard.seq <= last) return true;
      const rows = recent.filter((b) => sameInnings(b, scoreboard));
      if (scoreboard.seq && rows.at(-1)?.seq !== scoreboard.seq) return false;
      if (rows.some((b, i) => i && b.seq !== rows[i - 1].seq + 1)) return false;
      last = scoreboard.seq;
      initialized = true;
      clearTimeout(restTimer);
      clearTimeout(wakeTimer);
      setWaking(false);
      setMatch({ score: scoreboard, balls: rows });
      return true;
    }

    async function loadSnapshot(tries = 0) {
      if (signal.aborted || initialized) return;
      try {
        const { data } = await api.get("/matches", { signal, timeout: 75000 });
        if (signal.aborted || initialized) return;
        if (
          Array.isArray(data) &&
          hydrate(data.find((m) => m.id === "demo") || {})
        )
          return;
      } catch {
        if (signal.aborted || initialized) return;
      }
      setStatus("Reconnecting");
      restTimer = setTimeout(
        () => loadSnapshot(tries + 1),
        Math.min(15000, 500 * 2 ** tries) + Math.random() * 400,
      );
    }

    function connect() {
      if (signal.aborted || socket) return;
      try {
        const origin =
          import.meta.env.VITE_WS_URL || location.origin.replace(/^http/, "ws");
        const ws = new WebSocket(
          origin +
            "/ws?matchId=demo&since=" +
            (initialized ? last : "latest") +
            "&ready=1",
        );
        socket = ws;
        handshakeTimer = setTimeout(() => {
          if (socket === ws) ws.close();
        }, 10000);
        ws.onclose = () => {
          if (socket !== ws) return;
          clearTimeout(handshakeTimer);
          historyTimers.splice(0).forEach(clearTimeout);
          socket = null;
          retry();
        };
        ws.onopen = () => {
          if (signal.aborted || socket !== ws) return;
          history(ws, "chat");
          history(ws, "leaderboard");
        };
        ws.onmessage = ({ data }) => {
          if (signal.aborted || socket !== ws) return;
          const e = JSON.parse(data);
          if (e.type === "snapshot") {
            if (e.matchId !== "demo" || !hydrate(e)) ws.close();
          } else if (e.type === "ready") {
            if (!initialized || e.seq > last) return ws.close();
            clearTimeout(handshakeTimer);
            setStatus("Live");
          } else if (e.type === "ball") {
            if (
              !initialized ||
              e.matchId !== "demo" ||
              e.ball?.seq !== e.seq ||
              e.scoreboard?.seq !== e.seq ||
              !sameInnings(e.ball, e.scoreboard)
            )
              return ws.close();
            if (e.seq <= last) return;
            if (e.seq !== last + 1) return ws.close();
            attempt = 0;
            last = e.seq;
            setMatch((prev) => ({
              score: e.scoreboard,
              balls: sameInnings(e.ball, prev.score)
                ? [...prev.balls.slice(-29), e.ball]
                : [e.ball],
            }));
          } else if (e.type === "chat") {
            setChat((c) => [...c.slice(-39), e.message]);
          } else if (e.type === "leaderboard") {
            revision++;
            setBoard(e.leaderboard);
          } else if (e.type === "commentary") {
            setMatch((prev) => ({
              ...prev,
              balls: prev.balls.map((x) =>
                x.seq === e.seq ? { ...x, commentary: e.commentary } : x,
              ),
            }));
          }
        };
      } catch {
        retry();
      }
    }
    // Defer the initial request past StrictMode's mount/cleanup check.
    retryTimer = setTimeout(() => {
      loadSnapshot();
      connect();
    }, 0);
    return () => {
      controller.abort();
      clearTimeout(restTimer);
      clearTimeout(wakeTimer);
      clearTimeout(retryTimer);
      clearTimeout(handshakeTimer);
      historyTimers.forEach(clearTimeout);
      if (socket) {
        socket.onclose = socket.onopen = socket.onmessage = null;
        socket.close();
      }
    };
  }, []);
  return { balls, status, chat, board, score, preview, waking };
}
