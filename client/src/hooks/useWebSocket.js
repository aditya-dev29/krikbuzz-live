import { useEffect, useState } from "react";
import api from "../services/api";

export default function useWebSocket() {
  const [balls, setBalls] = useState([]);
  const [status, setStatus] = useState("Connecting");
  const [chat, setChat] = useState([]);
  const [board, setBoard] = useState([]);
  const [score, setScore] = useState(null);
  useEffect(() => {
    let stopped = false,
      ws,
      timer,
      last = 0,
      attempt = 0,
      initialized = false,
      revision = 0;
    function retry() {
      if (stopped) return;
      setStatus("Reconnecting");
      timer = setTimeout(
        connect,
        Math.min(15000, 500 * 2 ** attempt++) + Math.random() * 400,
      );
    }
    async function connect() {
      try {
        if (!initialized) {
          const {
            data: [match],
          } = await api.get("/matches");
          if (stopped) return;
          last = match.scoreboard.seq;
          setScore(match.scoreboard);
          setBalls(match.recent);
          initialized = true;
        }
        const origin =
          import.meta.env.VITE_WS_URL || location.origin.replace(/^http/, "ws");
        ws = new WebSocket(origin + "/ws?matchId=demo&since=" + last);
        ws.onclose = retry;
        ws.onopen = async () => {
          if (stopped) return;
          setStatus("Live");
          attempt = 0;
          const rev = revision;
          try {
            const [{ data: messages }, { data: ranking }] = await Promise.all(
              ["chat", "leaderboard"].map((k) => api.get("/matches/demo/" + k)),
            );
            if (stopped) return;
            setChat((old) =>
              [...new Map([...messages, ...old].map((m) => [m.id, m])).values()]
                .sort((a, b) => a.timestamp - b.timestamp)
                .slice(-40),
            );
            if (rev === revision) setBoard(ranking);
          } catch {
            if (!stopped) ws.close();
          }
        };
        ws.onmessage = ({ data }) => {
          if (stopped) return;
          const e = JSON.parse(data);
          if (e.type === "ball") {
            if (e.seq <= last) return;
            if (e.seq !== last + 1) return ws.close();
            last = e.seq;
            setScore(e.scoreboard);
            setBalls((b) => [...b.slice(-29), e.ball]);
          } else if (e.type === "chat")
            setChat((c) => [...c.slice(-39), e.message]);
          else if (e.type === "leaderboard") {
            revision++;
            setBoard(e.leaderboard);
          } else if (e.type === "commentary")
            setBalls((b) =>
              b.map((x) =>
                x.seq === e.seq ? { ...x, commentary: e.commentary } : x,
              ),
            );
        };
      } catch {
        retry();
      }
    }
    timer = setTimeout(connect, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, []);
  return { balls, status, chat, board, score };
}
