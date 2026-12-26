import { useEffect, useRef, useState } from "react";
import { Pause, Play, ScrollText } from "lucide-react";
import { api, type Json } from "./api";
import type { Tone } from "./lib";
import { Empty, Pill, Segmented, Toolbar, ToolButton } from "./ui";

const TONES: Record<string, Tone> = { WARNING: "amber", ERROR: "red", CRITICAL: "red" };
const KEEP = 1000;

export function Logs() {
  const [entries, setEntries] = useState<Json[] | null>(null);
  const [error, setError] = useState("");
  const [live, setLive] = useState(true);
  const [level, setLevel] = useState("all");
  const last = useRef(0);
  useEffect(() => {
    if (!live) return;
    let stale = false;
    let timer: number;
    const poll = async () => {
      try {
        const { items } = await api(`/logs?after=${last.current}`);
        if (stale) return;
        if (items.length) last.current = items[items.length - 1].id;
        setEntries((old) => [...items.slice().reverse(), ...(old || [])].slice(0, KEEP));
        setError("");
      } catch (e) {
        if (!stale) setError((e as Error).message);
      }
      if (!stale) timer = window.setTimeout(poll, 2000);
    };
    poll();
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [live]);
  const shown = (entries || []).filter((e) => level === "all" || TONES[e.level]);
  return (
    <>
      <Toolbar>
        <ToolButton icon={live ? Pause : Play} label={live ? "Pause" : "Resume"} onClick={() => setLive(!live)} />
      </Toolbar>
      <div className="content">
        <p className="stats">
          What Excludarr has done since it started, newest first. {live ? "New lines appear by themselves." : "Paused."} Activity keeps the permanent record of every action.
        </p>
        {error && (
          <p className="banner red" role="alert">
            {error}
          </p>
        )}
        <div className="log-filter">
          <Segmented
            label="Show"
            value={level}
            options={[
              ["all", "Everything"],
              ["problems", "Warnings and errors"],
            ]}
            onChange={setLevel}
          />
        </div>
        {!entries ? (
          !error && (
            <p className="hint" role="status">
              Loading…
            </p>
          )
        ) : !shown.length ? (
          <Empty icon={ScrollText} title={entries.length ? "No warnings or errors" : "Nothing logged yet"} />
        ) : (
          <div className="table-wrap">
            <table className="log">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Level</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.id}>
                    <td>{new Date(e.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })}</td>
                    <td>
                      <Pill tone={TONES[e.level]}>{e.level.toLowerCase()}</Pill>
                    </td>
                    <td>{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
