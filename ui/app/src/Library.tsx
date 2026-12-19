import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  CircleDashed,
  Clapperboard,
  ExternalLink,
  LayoutGrid,
  ListFilter,
  RefreshCw,
  Rows3,
  ShieldCheck,
} from "lucide-react";
import { api, type Json } from "./api";
import type { Shared } from "./types";
import { ACTIONS, bytes, relative, stepText, when, type Tone } from "./lib";
import { Empty, Mark, Modal, Pill, Toolbar, ToolButton } from "./ui";
import { loadPreview, usePreview } from "./preview";

export const poster = (url?: string, size = "w342") =>
  url ? url.replace("/t/p/original/", `/t/p/${size}/`) : undefined;

function observedText(o: Json | undefined): string[] {
  if (!o) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(o)) {
    if (v == null || v === "") continue;
    if (["min_quality", "tags", "genres", "total_units"].includes(k)) continue;
    if (k === "covered_units") {
      if (o.total_units > 1) out.push(`${v} of ${o.total_units} available`);
      continue;
    }
    if (k === "matched_offers" && Array.isArray(v)) {
      const seen = new Set(
        v.map(
          (x: Json) =>
            `${x.provider} · ${String(x.type).toLowerCase().replace("flatrate", "subscription")} · ${String(x.quality).toUpperCase()}`,
        ),
      );
      out.push(...seen);
    } else if (typeof v === "boolean") {
      continue; // the condition label already says it
    } else if (Array.isArray(v)) {
      if (v.length) out.push(`${k.replaceAll("_", " ")}: ${v.join(", ")}`);
    } else if (typeof v === "object") {
      continue;
    } else {
      const text = /\d{4}-\d\d-\d\dT/.test(String(v))
        ? when(String(v))
        : String(v);
      out.push(`${k.replaceAll("_", " ")}: ${text}`);
    }
  }
  return out;
}

export function Evidence({
  items,
  unknown,
}: {
  items: Json[];
  unknown?: boolean;
}) {
  return (
    <ul className="evidence">
      {items.map((e, i) => (
        <li key={i}>
          <Mark result={unknown && e.result !== true ? null : e.result} />
          <div>
            <span>{e.label || e.condition}</span>
            {observedText(e.observed).map((t) => (
              <small key={t}>{t}</small>
            ))}
          </div>
        </li>
      ))}
      {!items.length && <li className="hint">No evidence recorded.</li>}
    </ul>
  );
}

/** Group preview matches per media item; one title can match several rules. */
export function groupMatches(document: Json | null) {
  const byKey = new Map<string, Json[]>();
  for (const r of document?.rules || [])
    for (const m of r.matches || [])
      byKey.set(m.key, [...(byKey.get(m.key) || []), m]);
  return [...byKey.values()];
}

export const SORTS: Record<string, string> = {
  "": "Rule order",
  title: "Title",
  size: "Largest first",
  date: "Oldest added",
  year: "Oldest release",
};

/** Missing values sort last; mirrors `excludarr --sort` in the CLI. */
export function sortTitles(groups: Json[][], by: string) {
  const key: Record<string, (m: Json) => number> = {
    size: (m) => -(m.size_bytes || 0),
    date: (m) => (m.added ? Date.parse(m.added) : Infinity),
    year: (m) => m.year ?? Infinity,
  };
  if (by === "title")
    return [...groups].sort((a, b) =>
      a[0].title.localeCompare(b[0].title, undefined, { sensitivity: "base" }),
    );
  if (!key[by]) return groups;
  // Infinity - Infinity is NaN, which sort() treats as equal.
  return [...groups].sort((a, b) => key[by](a[0]) - key[by](b[0]));
}

function remembered(name: string, fallback: string) {
  try {
    return localStorage.getItem(name) || fallback;
  } catch {
    return fallback;
  }
}

function remember(name: string, value: string) {
  try {
    localStorage.setItem(name, value);
  } catch {
    /* per-viewer convenience only */
  }
}

function links(m: Json) {
  const ids = m.ids || {};
  const out: [string, string][] = [];
  if (ids.tmdb)
    out.push([
      "TMDB",
      `https://www.themoviedb.org/${m.media === "movie" ? "movie" : "tv"}/${ids.tmdb}`,
    ]);
  if (ids.imdb) out.push(["IMDb", `https://www.imdb.com/title/${ids.imdb}`]);
  if (ids.tvdb)
    out.push(["TheTVDB", `https://thetvdb.com/dereferrer/series/${ids.tvdb}`]);
  return out;
}

export function Library({ doc, work, busy, go }: Shared) {
  const rules: Json[] = doc.data.rules || [];
  const ruleOf = (name: string) => rules.find((r) => r.name === name);
  const toneOf = (rule: string): Tone =>
    ACTIONS[ruleOf(rule)?.action]?.tone || "grey";
  const data = usePreview(doc.revision);
  const [view, setView] = useState(() =>
    remembered("excludarr.view", "posters"),
  );
  const [sort, setSort] = useState(() => remembered("excludarr.sort", ""));
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<Json[] | null>(null);
  const refresh = (force = true) =>
    work(() => loadPreview(doc.revision, force));
  useEffect(() => {
    if (rules.length) refresh(false);
  }, [doc.revision]);
  function pick(v: string) {
    setView(v);
    remember("excludarr.view", v);
  }
  function order(v: string) {
    setSort(v);
    remember("excludarr.sort", v);
  }
  const [act, setAct] = useState("");
  const actionOf = (ms: Json[]) => ruleOf(ms[0].rule)?.action || "";
  const byRule = useMemo(
    () =>
      groupMatches(data).filter(
        (ms) => !filter || ms.some((m) => m.rule === filter),
      ),
    [data, filter],
  );
  // Chips count the title under the rule that acts on it first, like the poster chip.
  const chips = useMemo(() => {
    const n = new Map<string, number>();
    for (const ms of byRule)
      n.set(actionOf(ms), (n.get(actionOf(ms)) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [byRule, rules]);
  const shown = chips.some(([a]) => a === act) ? act : "";
  const titles = useMemo(
    () =>
      sortTitles(
        shown ? byRule.filter((ms) => actionOf(ms) === shown) : byRule,
        sort,
      ),
    [byRule, shown, sort],
  );
  const matchCount = titles.reduce((n, ms) => n + ms.length, 0);
  const unknown = (data?.rules || []).reduce(
    (n: number, r: Json) => n + (r.diagnostics?.unknown_count || 0),
    0,
  );
  const summary = data?.summary || {};
  return (
    <>
      <Toolbar
        end={
          <>
            <label className="tool-select">
              <ListFilter size={18} aria-hidden />
              <span className="sr-only">Show matches for</span>
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">All rules</option>
                {rules.map((r) => (
                  <option key={r.name}>{r.name}</option>
                ))}
              </select>
            </label>
            <label className="tool-select">
              <ArrowUpDown size={18} aria-hidden />
              <span className="sr-only">Sort titles by</span>
              <select value={sort} onChange={(e) => order(e.target.value)}>
                {Object.entries(SORTS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <ToolButton
              icon={LayoutGrid}
              label="Posters"
              pressed={view === "posters"}
              onClick={() => pick("posters")}
            />
            <ToolButton
              icon={Rows3}
              label="Table"
              pressed={view === "table"}
              onClick={() => pick("table")}
            />
          </>
        }
      >
        <ToolButton
          icon={RefreshCw}
          label={busy ? "Checking…" : "Refresh"}
          spin={busy}
          disabled={busy || !rules.length}
          onClick={() => refresh()}
        />
      </Toolbar>
      <div className="content">
        {!rules.length ? (
          <Empty icon={Clapperboard} title="Start with a rule">
            <p>
              Rules decide what leaves your library. Nothing changes until you
              activate one.
            </p>
            <button className="primary" onClick={() => go("rules/new")}>
              Create your first rule
            </button>
          </Empty>
        ) : !data ? (
          <Empty
            icon={RefreshCw}
            title={busy ? "Checking your library…" : "No results loaded"}
          >
            <p>
              {busy
                ? "Every rule is evaluated in preview. Nothing is changed."
                : "Refresh to evaluate your rules again."}
            </p>
          </Empty>
        ) : (
          <>
            <p className="stats" role="status">
              <strong>
                {titles.length} {titles.length === 1 ? "title" : "titles"}
              </strong>{" "}
              · {matchCount} rule {matchCount === 1 ? "match" : "matches"} ·{" "}
              {bytes(summary.estimated_now_bytes)} reclaimable now ·{" "}
              {bytes(summary.estimated_after_grace_bytes)} after grace
              {unknown > 0 && (
                <>
                  {" "}
                  ·{" "}
                  <CircleDashed
                    size={14}
                    className="mark unknown"
                    aria-hidden
                  />{" "}
                  {unknown} unknown, never acted on
                </>
              )}
            </p>
            {chips.length > 1 && (
              <div
                className="chips"
                role="group"
                aria-label="Show titles by action"
              >
                <button
                  className="chip"
                  aria-pressed={!shown}
                  onClick={() => setAct("")}
                >
                  All <span>{byRule.length}</span>
                </button>
                {chips.map(([a, n]) => (
                  <button
                    key={a}
                    className={`chip ${ACTIONS[a]?.tone || "grey"}`}
                    aria-pressed={shown === a}
                    onClick={() => setAct(shown === a ? "" : a)}
                  >
                    {ACTIONS[a]?.label || "No action"} <span>{n}</span>
                  </button>
                ))}
              </div>
            )}
            {!titles.length ? (
              <Empty icon={Clapperboard} title="Nothing matches right now">
                <p>
                  Your rules found no titles. Open a rule to see which condition
                  filters everything out.
                </p>
              </Empty>
            ) : view === "table" ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Rules</th>
                      <th>Next step</th>
                      <th className="num">Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {titles.map((ms) => (
                      <tr
                        key={ms[0].key}
                        className="media-card"
                        onClick={() => setOpen(ms)}
                      >
                        <td>
                          <button className="link" onClick={() => setOpen(ms)}>
                            {ms[0].title}
                          </button>
                        </td>
                        <td>
                          <span className="pills">
                            {ms.map((m) => (
                              <Pill key={m.rule} tone={toneOf(m.rule)}>
                                {m.rule}
                              </Pill>
                            ))}
                          </span>
                        </td>
                        <td>{stepText(ms[0], ruleOf(ms[0].rule))}</td>
                        <td className="num">{bytes(ms[0].size_bytes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="poster-grid">
                {titles.map((ms) => {
                  const m = ms[0];
                  const img = ms.find((x) => x.poster)?.poster;
                  const due = ms.find((x) => x.due_at)?.due_at;
                  const unknownMatch = ms.some((x) => x.matched === false);
                  const unit =
                    m.media === "season" || m.media === "episode"
                      ? m.title.split(" – ").at(-1)
                      : "";
                  return (
                    <button
                      className="media-card"
                      key={m.key}
                      onClick={() => setOpen(ms)}
                    >
                      <span className="poster">
                        {img ? (
                          <img src={poster(img)} alt="" loading="lazy" />
                        ) : (
                          <span className="poster-empty">{m.title}</span>
                        )}
                        <span className={`poster-chip ${toneOf(m.rule)}`}>
                          {ACTIONS[ruleOf(m.rule)?.action]?.label ||
                            "No action"}
                        </span>
                        {(due || unknownMatch) && (
                          <span className="corner">
                            {unknownMatch ? "Unknown" : relative(due)}
                          </span>
                        )}
                        {unit && <span className="unit">{unit}</span>}
                      </span>
                      <span className="card-body">
                        <strong>{m.title}</strong>
                        <span className="meta">
                          <span>{bytes(m.size_bytes)}</span>
                          <span>{m.media}</span>
                        </span>
                        <span className="rules-line">
                          {ms.map((x) => x.rule).join(", ")}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
      <Modal
        open={!!open}
        onClose={() => setOpen(null)}
        title={open?.[0].title}
        wide
      >
        {open && (
          <div className="details">
            {open.find((x) => x.poster) ? (
              <img
                className="details-poster"
                src={poster(open.find((x) => x.poster)!.poster, "w500")}
                alt=""
              />
            ) : null}
            <div>
              <p className="meta">
                {open[0].media} · {bytes(open[0].size_bytes)}
                {links(open[0]).map(([label, href]) => (
                  <a key={label} href={href} target="_blank" rel="noreferrer">
                    {label} <ExternalLink size={13} aria-hidden />
                  </a>
                ))}
              </p>
              <div className="exclude-row">
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    work(async () => {
                      await api("/exceptions/add", {
                        rule: "*",
                        item_key: open[0].key,
                        title: open[0].title,
                      });
                      setOpen(null);
                      await loadPreview(doc.revision, true);
                    })
                  }
                >
                  <ShieldCheck size={15} aria-hidden /> Add exception
                </button>
                <span className="hint">
                  Every rule skips this title from then on. Undo it on the
                  Exceptions page.
                </span>
              </div>
              {open.map((m) => (
                <article className="match" key={m.rule}>
                  <header>
                    <button
                      className="link"
                      onClick={() => go(`rules/${encodeURIComponent(m.rule)}`)}
                    >
                      {m.rule}
                    </button>
                    <Pill tone={toneOf(m.rule)}>{m.action}</Pill>
                  </header>
                  <p className="step">
                    {stepText(m, ruleOf(m.rule))}
                    {m.due_at &&
                      ` · due ${when(m.due_at)} (${relative(m.due_at)})`}
                  </p>
                  <Evidence
                    items={m.evidence || []}
                    unknown={m.matched === false}
                  />
                </article>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
