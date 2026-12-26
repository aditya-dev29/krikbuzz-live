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

export default function useWebSocket() {
  const [balls, setBalls] = useState([]);
  const [status, setStatus] = useState("Connecting");
  const [chat, setChat] = useState([]);
  const [board, setBoard] = useState([]);
  const [score, setScore] = useState(null);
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
    let socket, retryTimer, handshakeTimer;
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

    async function connect() {
      if (signal.aborted || socket) return;
      try {
        if (!initialized) {
          setStatus("Connecting");
          // Allow a cold instance to start without extending the timeout for writes.
          const { data } = await api.get("/matches", {
            signal,
            timeout: 75000,
          });
          if (signal.aborted) return;
          const match =
            Array.isArray(data) && data.find((m) => m.id === "demo");
          if (
            !Number.isSafeInteger(match?.scoreboard?.seq) ||
            !Array.isArray(match.recent)
          ) {
            retry();
            return;
          }
          last = match.scoreboard.seq;
          setScore(match.scoreboard);
          setBalls(match.recent);
          initialized = true;
          clearTimeout(wakeTimer);
          setWaking(false);
          setStatus("Connecting");
          attempt = 0;
        }
        const origin =
          import.meta.env.VITE_WS_URL || location.origin.replace(/^http/, "ws");
        const ws = new WebSocket(origin + "/ws?matchId=demo&since=" + last);
        socket = ws;
        handshakeTimer = setTimeout(() => {
          if (socket === ws && ws.readyState === 0) ws.close();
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
          clearTimeout(handshakeTimer);
          setStatus("Live");
          history(ws, "chat");
          history(ws, "leaderboard");
        };
        ws.onmessage = ({ data }) => {
          if (signal.aborted || socket !== ws) return;
          const e = JSON.parse(data);
          if (e.type === "ball") {
            if (e.seq <= last) return;
            if (e.seq !== last + 1) return ws.close();
            attempt = 0;
            last = e.seq;
            setScore(e.scoreboard);
            setBalls((b) => [...b.slice(-29), e.ball]);
          } else if (e.type === "chat") {
            setChat((c) => [...c.slice(-39), e.message]);
          } else if (e.type === "leaderboard") {
            revision++;
            setBoard(e.leaderboard);
          } else if (e.type === "commentary") {
            setBalls((b) =>
              b.map((x) =>
                x.seq === e.seq ? { ...x, commentary: e.commentary } : x,
              ),
            );
          }
        };
      } catch {
        retry();
      }
    }
    // Defer the initial request past StrictMode's mount/cleanup check.
    retryTimer = setTimeout(connect, 0);
    return () => {
      controller.abort();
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
