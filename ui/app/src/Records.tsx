import { useEffect, useState } from "react";
import { History, Hourglass, RefreshCw, ShieldCheck } from "lucide-react";
import { api, type Json } from "./api";
import type { Shared } from "./types";
import { bytes, relative, when } from "./lib";
import { Empty, Mark, Toolbar, ToolButton } from "./ui";
import { Evidence } from "./Library";

const PAGES = {
  queue: {
    api: "Grace queue",
    icon: Hourglass,
    empty: "The grace queue is empty",
    help: "Titles wait here when an active rule has a grace period. Rescue them before they are due.",
  },
  exceptions: {
    api: "Exceptions",
    icon: ShieldCheck,
    empty: "No exceptions",
    help: "Titles you excepted in the Library are skipped by every rule. Titles rescued for good from the queue are skipped by that rule only.",
  },
  activity: {
    api: "Activity",
    icon: History,
    empty: "No activity yet",
    help: "Every action an active rule performs is recorded here.",
  },
};

export function Records({ page, work, busy }: Shared & { page: keyof typeof PAGES }) {
  const meta = PAGES[page];
  const [items, setItems] = useState<Json[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const load = () =>
    work(async () => {
      setItems((await api("/records/" + encodeURIComponent(meta.api))).items || []);
    });
  useEffect(() => {
    setItems(null);
    load();
  }, [page]);
  const act = (path: string, body: Json) =>
    work(async () => {
      setWarnings((await api(path, body)).warnings || []);
      setItems((await api("/records/" + encodeURIComponent(meta.api))).items || []);
    });
  return (
    <>
      <Toolbar>
        <ToolButton icon={RefreshCw} label="Refresh" spin={busy} disabled={busy} onClick={load} />
      </Toolbar>
      <div className="content">
        <p className="stats">{meta.help}</p>
        {warnings.map((w) => (
          <p className="banner amber" role="status" key={w}>
            {w}
          </p>
        ))}
        {!items ? (
          <p className="hint" role="status">
            Loading…
          </p>
        ) : !items.length ? (
          <Empty icon={meta.icon} title={meta.empty} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                {page === "queue" ? (
                  <tr>
                    <th>Title</th>
                    <th>Rule</th>
                    <th>Due</th>
                    <th className="num">Size</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                ) : page === "exceptions" ? (
                  <tr>
                    <th>Title</th>
                    <th>Rule</th>
                    <th>Since</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                ) : (
                  <tr>
                    <th>When</th>
                    <th>Title</th>
                    <th>Rule</th>
                    <th>Action</th>
                    <th>Result</th>
                    <th className="num">Freed</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {items.map((r, i) =>
                  page === "queue" ? (
                    <tr key={i}>
                      <td>
                        {r.evidence?.length ? (
                          <details className="queue-why">
                            <summary>{r.title}</summary>
                            <Evidence items={r.evidence} />
                          </details>
                        ) : (
                          r.title
                        )}
                      </td>
                      <td>{r.rule}</td>
                      <td>
                        {relative(r.due_at)}
                        <small className="block">{when(r.due_at)}</small>
                      </td>
                      <td className="num">{bytes(r.size_bytes)}</td>
                      <td className="row-actions">
                        <button className="secondary" disabled={busy} onClick={() => act("/rescue", { rule: r.rule, item_key: r.item_key, forever: false })}>
                          Rescue once
                        </button>
                        <button className="secondary" disabled={busy} onClick={() => act("/rescue", { rule: r.rule, item_key: r.item_key, forever: true })}>
                          Keep forever
                        </button>
                      </td>
                    </tr>
                  ) : page === "exceptions" ? (
                    <tr key={i}>
                      <td>{r.title}</td>
                      <td>{r.rule === "*" ? "All rules" : r.rule}</td>
                      <td>{when(r.created_at)}</td>
                      <td className="row-actions">
                        <button className="secondary" disabled={busy} onClick={() => act("/exceptions/remove", { rule: r.rule, item_key: r.item_key })}>
                          Remove exception
                        </button>
                      </td>
                    </tr>
                  ) : (
                    <tr key={i}>
                      <td>{when(r.at)}</td>
                      <td>{r.title}</td>
                      <td>{r.rule}</td>
                      <td>{r.action}</td>
                      <td>
                        <span className="result">
                          <Mark result={!!r.ok} /> {r.ok ? "Done" : "Failed"}
                        </span>
                        {(r.detail || r.side_effect_errors?.length > 0) && (
                          <small className="block">{[r.detail, ...(r.side_effect_errors || [])].filter(Boolean).join(" · ")}</small>
                        )}
                      </td>
                      <td className="num">{r.size_freed ? bytes(r.size_freed) : "—"}</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
