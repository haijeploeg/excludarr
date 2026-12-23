import { useEffect, useState } from "react";
import { History, Hourglass, RefreshCw, ShieldCheck } from "lucide-react";
import { api, type Json } from "./api";
import type { Shared } from "./types";
import { bytes, relative, when } from "./lib";
import { Empty, Mark, Modal, Toolbar, ToolButton } from "./ui";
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
    help: "Every action an active rule performs is recorded here. A title that left your streaming services can be brought back.",
  },
};

const names = (labels: string[]) => labels.join(", ");

/** Three-valued: a list of providers, an empty list (not streaming) or null (unknown). */
function Streaming({ status }: { status: Json | undefined }) {
  const was: string[] | null = status?.was ?? null;
  const now: string[] | null = status?.now ?? null;
  const before = was && (was.length ? `Was on ${names(was)}` : "Was not streaming");
  if (!now)
    return (
      <span className="result">
        <Mark result={null} /> {before ? `${before} · now unknown` : "Unknown"}
      </span>
    );
  if (!before) return <>{now.length ? `Now on ${names(now)}` : "Not streaming"}</>;
  const after = now.length ? `now on ${names(now)}` : was!.length ? "no longer streaming" : "still not streaming";
  return <>{`${before} · ${after}`}</>;
}

export function Records({ page, work, busy }: Shared & { page: keyof typeof PAGES }) {
  const meta = PAGES[page];
  const [items, setItems] = useState<Json[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<Record<string, Json> | null>(null);
  const [restore, setRestore] = useState<Json | null>(null);
  const load = () =>
    work(async () => {
      setItems((await api("/records/" + encodeURIComponent(meta.api))).items || []);
    });
  useEffect(() => {
    setItems(null);
    load();
  }, [page]);
  // Streaming status is slow (JustWatch, Radarr, Sonarr): load it after the table, in one call.
  useEffect(() => {
    if (page !== "activity" || !items?.length) return;
    let stale = false;
    api("/activity/status", { ids: items.map((r) => r.id) }).then(
      (d) => stale || setStatuses(Object.fromEntries(d.items.map((s: Json) => [s.id, s]))),
      () => stale || setStatuses({}),
    );
    return () => {
      stale = true;
    };
  }, [items]);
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
                    <th>Streaming</th>
                    <th className="num">Freed</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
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
                      <td>{statuses ? <Streaming status={statuses[r.id]} /> : <span className="hint">Checking…</span>}</td>
                      <td className="num">{r.size_freed ? bytes(r.size_freed) : "—"}</td>
                      <td className="row-actions">
                        {statuses?.[r.id]?.restorable === true && (
                          <button className="secondary" disabled={busy} onClick={() => setRestore(r)}>
                            Bring back
                          </button>
                        )}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Modal
        open={!!restore}
        onClose={() => setRestore(null)}
        title={`Bring back “${restore?.title}”?`}
        footer={
          <>
            <button onClick={() => setRestore(null)}>Cancel</button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                setRestore(null);
                act("/activity/restore", { id: restore!.id, confirmed: true });
              }}
            >
              Bring back
            </button>
          </>
        }
      >
        <p>
          {restore?.restore
            ? `Add it to ${restore.item_key.startsWith("radarr") ? "Radarr" : "Sonarr"} again in ${restore.restore.rootFolderPath} with the same quality profile and search for it now. This starts a download.`
            : "Monitor it again and search for it now. This starts a download."}
        </p>
      </Modal>
    </>
  );
}
