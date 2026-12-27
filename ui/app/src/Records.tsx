import { useEffect, useState } from "react";
import { History, Hourglass, LayoutGrid, Play, RefreshCw, Rows3, Search, ShieldCheck } from "lucide-react";
import { api, type Json } from "./api";
import type { Shared } from "./types";
import { ACTIONS, bytes, relative, when } from "./lib";
import { Empty, Mark, Modal, Toolbar, ToolButton } from "./ui";
import { Evidence, poster, remember, remembered } from "./Library";
import { clearPreview } from "./preview";
import { count, freesSpace, runBlocked } from "./Rules";

const PAGES = {
  queue: {
    api: "Grace queue",
    icon: Hourglass,
    empty: "The grace queue is empty",
    help: "Titles wait here when an active rule has a grace period. Rescue them before they are due, or select titles to act on them now.",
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

const rowKey = (r: Json) => `${r.rule}\n${r.item_key}`;
/** Adds up sizes, counting a title queued by two rules once. */
const total = (rows: Json[]) => [...new Map(rows.map((r) => [r.item_key, r.size_bytes || 0])).values()].reduce((a, b) => a + b, 0);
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

export function Records({ page, work, busy, doc, notify }: Shared & { page: keyof typeof PAGES }) {
  const meta = PAGES[page];
  const [items, setItems] = useState<Json[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<Record<string, Json> | null>(null);
  const [restore, setRestore] = useState<Json | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [view, setView] = useState(() => remembered("excludarr.queueView", "table"));
  const [query, setQuery] = useState("");
  const [posters, setPosters] = useState<Record<string, string>>({});
  const grid = page === "queue" && view === "posters";
  const pickView = (v: string) => {
    setView(v);
    remember("excludarr.queueView", v);
  };
  const ruleOf = (name: string): Json | undefined => (doc.data.rules || []).find((r: Json) => r.name === name);
  const blocked = (r: Json) => {
    const rule = ruleOf(r.rule);
    return rule ? runBlocked(rule) : "This rule no longer exists.";
  };
  // Derived from the loaded rows, so a title that left the queue is never selected.
  // The search only narrows what is shown: titles picked earlier stay selected.
  const chosen = page === "queue" ? (items || []).filter((r) => picked.has(rowKey(r)) && !blocked(r)) : [];
  const q = query.trim().toLowerCase();
  const found = (items || []).filter((r) => !q || r.title.toLowerCase().includes(q) || r.rule.toLowerCase().includes(q));
  const selectable = page === "queue" ? found.filter((r) => !blocked(r)) : [];
  const allPicked = selectable.length > 0 && selectable.every((r) => picked.has(rowKey(r)));
  const pickShown = () =>
    setPicked((old) => {
      const next = new Set(old);
      for (const r of selectable) allPicked ? next.delete(rowKey(r)) : next.add(rowKey(r));
      return next;
    });
  const freed = total(chosen.filter((r) => freesSpace(ruleOf(r.rule)!)));
  const toggle = (key: string) =>
    setPicked((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const load = () =>
    work(async () => {
      setItems((await api("/records/" + encodeURIComponent(meta.api))).items || []);
    });
  useEffect(() => {
    setItems(null);
    setPicked(new Set());
    setQuery("");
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
  // Artwork comes from Radarr and Sonarr: only fetched when shown, and the cards work without it.
  useEffect(() => {
    if (!grid || !items?.length) return;
    let stale = false;
    api("/queue/posters").then(
      (d) => stale || setPosters(d.posters || {}),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [grid, items]);
  const act = (path: string, body: Json) =>
    work(async () => {
      setWarnings((await api(path, body)).warnings || []);
      setItems((await api("/records/" + encodeURIComponent(meta.api))).items || []);
    });
  const runChosen = () =>
    work(async () => {
      try {
        const r = await api("/queue/run", {
          items: chosen.map(({ rule, item_key }) => ({ rule, item_key })),
          revision: doc.revision,
          confirmed: true,
        });
        const parts = [`${r.executed} done`];
        if (r.failed) parts.push(`${r.failed} failed (see Activity)`);
        if (r.dropped) parts.push(`${r.dropped} no longer matched and left the queue`);
        if (r.unknown) parts.push(`${r.unknown} still waiting because a condition is unknown`);
        if (r.warnings) parts.push(`${r.warnings} cleanup ${r.warnings === 1 ? "warning" : "warnings"} (see Activity)`);
        notify(`Queue: ${parts.join(", ")}.`);
        setPicked(new Set());
      } finally {
        // Also after an error: some actions may have completed, and the banner is behind the dialog.
        clearPreview();
        setConfirm(false);
        setItems((await api("/records/" + encodeURIComponent(meta.api))).items || []);
      }
    });
  const selectAll = (
    <input
      type="checkbox"
      aria-label="Select all titles"
      disabled={busy || !selectable.length}
      checked={allPicked}
      onChange={pickShown}
    />
  );
  const selectOne = (r: Json) => (
    <input
      type="checkbox"
      aria-label={`Select ${r.title} for ${r.rule}`}
      title={blocked(r) || undefined}
      disabled={busy || !!blocked(r)}
      checked={picked.has(rowKey(r)) && !blocked(r)}
      onChange={() => toggle(rowKey(r))}
    />
  );
  // A disabled checkbox alone looks broken: say why this title cannot be selected.
  const reason = (r: Json) => blocked(r) && <small className="block">Cannot be selected. {blocked(r)}</small>;
  const rescue = (r: Json) => (
    <>
      <button className="secondary" disabled={busy} onClick={() => act("/rescue", { rule: r.rule, item_key: r.item_key, forever: false })}>
        Rescue once
      </button>
      <button className="secondary" disabled={busy} onClick={() => act("/rescue", { rule: r.rule, item_key: r.item_key, forever: true })}>
        Keep forever
      </button>
    </>
  );
  return (
    <>
      <Toolbar
        end={
          <>
            <label className="tool-select">
              <Search size={18} aria-hidden />
              <span className="sr-only">Search titles and rules</span>
              <input type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            {page === "queue" && (
              <>
                <ToolButton icon={LayoutGrid} label="Posters" pressed={grid} onClick={() => pickView("posters")} />
                <ToolButton icon={Rows3} label="Table" pressed={!grid} onClick={() => pickView("table")} />
              </>
            )}
          </>
        }
      >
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
        ) : !found.length ? (
          <Empty icon={Search} title={`Nothing found for “${query.trim()}”`} />
        ) : grid ? (
          <>
            <label className="select-all">{selectAll} Select all</label>
            <div className="poster-grid">
              {found.map((r) => (
                <div className="queue-card" key={rowKey(r)}>
                  <label className="media-card">
                    <span className="poster">
                      {selectOne(r)}
                      {posters[r.item_key] ? (
                        <img src={poster(posters[r.item_key])} alt="" loading="lazy" />
                      ) : (
                        <span className="poster-empty">{r.title}</span>
                      )}
                      <span className="poster-chip amber" title={when(r.due_at)}>
                        {relative(r.due_at)}
                      </span>
                    </span>
                    <span className="card-body">
                      <strong>{r.title}</strong>
                      <span className="meta">
                        <span>{bytes(r.size_bytes)}</span>
                      </span>
                      <span className="rules-line">{r.rule}</span>
                      {reason(r)}
                    </span>
                  </label>
                  <div className="row-actions">{rescue(r)}</div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                {page === "queue" ? (
                  <tr>
                    <th>
                      {selectAll}
                    </th>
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
                {found.map((r, i) =>
                  page === "queue" ? (
                    <tr key={rowKey(r)}>
                      <td>
                        {selectOne(r)}
                      </td>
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
                      <td>
                        {r.rule}
                        {reason(r)}
                      </td>
                      <td>
                        {relative(r.due_at)}
                        <small className="block">{when(r.due_at)}</small>
                      </td>
                      <td className="num">{bytes(r.size_bytes)}</td>
                      <td className="row-actions">
                        {rescue(r)}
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
                          <Mark result={!!r.ok} /> {!r.ok ? "Failed" : r.side_effect_errors?.length ? "Done, cleanup failed" : "Done"}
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
        {chosen.length > 0 && (
          <div className="select-bar" role="group" aria-label="Selection">
            <strong role="status">
              {chosen.length} selected{freed ? ` · ${bytes(freed)}` : ""}
            </strong>
            <button onClick={() => setPicked(new Set())}>Clear</button>
            <button className="danger" disabled={busy} onClick={() => setConfirm(true)}>
              <Play size={15} aria-hidden /> Act now
            </button>
          </div>
        )}
      </div>
      <Modal
        open={confirm && chosen.length > 0}
        onClose={() => setConfirm(false)}
        title={`Act on ${count(chosen.length)} now?`}
        footer={
          <>
            <button onClick={() => setConfirm(false)}>Cancel</button>
            <button className="danger" disabled={busy} onClick={runChosen}>
              {busy ? "Running…" : "Act now"}
            </button>
          </>
        }
      >
        <ul className="run-steps">
          {[...new Set(chosen.map((r) => r.rule as string))].map((name) => {
            const rows = chosen.filter((r) => r.rule === name);
            const rule = ruleOf(name)!;
            return (
              <li key={name}>
                <strong>
                  {ACTIONS[rule.action]?.label || rule.action}: {count(rows.length)}
                  {freesSpace(rule) ? ` · ${bytes(total(rows))}` : ""}
                </strong>
                <small className="block">
                  {name}: {names(rows.map((r) => r.title))}
                </small>
              </li>
            );
          })}
        </ul>
        <p className="help">
          This changes your real library and skips the rest of the grace period. Each rule is checked again first; a title that no
          longer matches is left alone.
        </p>
      </Modal>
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
