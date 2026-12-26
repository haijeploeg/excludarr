import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  CircleDashed,
  Clapperboard,
  ExternalLink,
  LayoutGrid,
  ListChecks,
  ListFilter,
  RefreshCw,
  Rows3,
  Search,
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

/** A movie is its own title; Sonarr seasons and episodes belong to their series. */
const titleKey = (key: string) => {
  const [arr, , id] = key.split(":");
  return arr === "sonarr" ? `sonarr:series:${id}` : key;
};
const isUnit = (m: Json) => m.media === "season" || m.media === "episode";
const guarded = (m: Json) => m.next_step === "protected";
/** A match a rule acts on: not unknown, not skipped and not protected by an exception. */
export const acts = (m: Json) =>
  m.matched !== false && m.next_step !== "skip" && !guarded(m);

export type Title = {
  key: string;
  name: string;
  /** One entry per media item (the series, a season, an episode), each with its rule matches. */
  items: Json[][];
  /** The match that decides what happens to the title: the first one a rule acts on. */
  lead: Json;
  size: number;
};

/** One entry per movie or series, with its seasons and episodes folded in. */
export function groupTitles(document: Json | null): Title[] {
  const byTitle = new Map<string, Json[][]>();
  for (const item of groupMatches(document)) {
    const key = titleKey(item[0].key);
    byTitle.set(key, [...(byTitle.get(key) || []), item]);
  }
  return [...byTitle].map(([key, found]) => {
    const items = [...found].sort(
      (a, b) => Number(isUnit(a[0])) - Number(isUnit(b[0])),
    );
    const whole = items.find((ms) => !isUnit(ms[0]));
    const all = items.flat();
    const sum = (media: string) =>
      items
        .filter((ms) => ms[0].media === media)
        .reduce((n, ms) => n + (ms[0].size_bytes || 0), 0);
    return {
      key,
      name: whole ? whole[0].title : items[0][0].title.split(" – ")[0],
      items,
      lead: all.find(acts) || all[0],
      // ponytail: the series' own size, else its matched seasons, else its matched episodes,
      // so nothing is counted twice; an episode outside a matched season is left out.
      size: whole ? whole[0].size_bytes || 0 : sum("season") || sum("episode"),
    };
  });
}

/** The streaming services a title was found on, over all its seasons and episodes. */
export function providersOf(title: Title): string[] {
  const names = title.items
    .flat()
    .flatMap((m) => m.evidence || [])
    .flatMap((e: Json) => e.observed?.matched_offers || [])
    .map((o: Json) => o.provider)
    .filter(Boolean);
  return [...new Set<string>(names)].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
}

/** Neutral pills: where the title streams. At most three, the rest behind "+N". */
function Providers({ title }: { title: Title }) {
  const names = providersOf(title);
  if (!names.length) return null;
  return (
    <span className="pills providers">
      {names.slice(0, 3).map((name) => (
        <span className="pill provider" key={name}>
          {name}
        </span>
      ))}
      {names.length > 3 && (
        <span className="pill provider" title={names.join(", ")}>
          <span aria-hidden>+{names.length - 3}</span>
          <span className="sr-only">{names.slice(3).join(", ")}</span>
        </span>
      )}
    </span>
  );
}

export const SORTS: Record<string, string> = {
  "": "Rule order",
  title: "Title",
  size: "Largest first",
  date: "Oldest added",
  year: "Oldest release",
};

/** Missing values sort last; mirrors `excludarr --sort` in the CLI. */
export function sortTitles(titles: Title[], by: string) {
  const key: Record<string, (t: Title) => number> = {
    size: (t) => -t.size,
    date: (t) => (t.lead.added ? Date.parse(t.lead.added) : Infinity),
    year: (t) => t.lead.year ?? Infinity,
  };
  if (by === "title")
    return [...titles].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
  if (!key[by]) return titles;
  // Infinity - Infinity is NaN, which sort() treats as equal.
  return [...titles].sort((a, b) => key[by](a) - key[by](b));
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What a card covers besides the whole title: "S02", or "8 seasons, 2 episodes". */
function unitLabel(t: Title) {
  const units = t.items.filter((ms) => isUnit(ms[0]));
  if (units.length === 1) return units[0][0].title.split(" – ").at(-1);
  const count = (media: string) =>
    units.filter((ms) => ms[0].media === media).length;
  return [
    count("season") && plural(count("season"), "season"),
    count("episode") && plural(count("episode"), "episode"),
  ]
    .filter(Boolean)
    .join(", ");
}

/** Chips for states that cut across actions. */
const STATES: [string, string, Tone, (m: Json) => boolean][] = [
  ["?grace", "In grace", "amber", (m) => !!m.due_at],
  ["?unknown", "Unknown", "grey", (m) => m.matched === false],
  ["?protected", "Protected", "grey", guarded],
];

export function remembered(name: string, fallback: string) {
  try {
    return localStorage.getItem(name) || fallback;
  } catch {
    return fallback;
  }
}

export function remember(name: string, value: string) {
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

export function Library({ doc, work, busy, go, notify }: Shared) {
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
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Title | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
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
  const actionOf = (t: Title) => ruleOf(t.lead.rule)?.action || "";
  const all = useMemo(() => groupTitles(data), [data]);
  // Derived from the loaded titles, so a key that left the data is never selected.
  const chosen = all.filter((t) => picked.has(t.key));
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter(
      (t) =>
        (!filter || t.items.flat().some((m) => m.rule === filter)) &&
        (!q || t.name.toLowerCase().includes(q)),
    );
  }, [all, filter, query]);
  // A title only an exception keeps is listed under the Protected chip alone.
  const listed = useMemo(
    () => found.filter((t) => !t.items.flat().every(guarded)),
    [found],
  );
  // A title counts once, under the action of the rule that acts on it, like its poster chip.
  const chips = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of listed) n.set(actionOf(t), (n.get(actionOf(t)) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [listed, rules]);
  const states = STATES.map(
    ([id, label, tone, test]) =>
      [
        id,
        label,
        tone,
        found.filter((t) => t.items.flat().some(test)),
      ] as const,
  ).filter(([, , , hit]) => hit.length);
  const shown =
    chips.some(([a]) => a === act) || states.some(([id]) => id === act)
      ? act
      : "";
  const titles = useMemo(() => {
    const state = states.find(([id]) => id === shown);
    return sortTitles(
      state
        ? state[3]
        : shown
          ? listed.filter((t) => actionOf(t) === shown)
          : listed,
      sort,
    );
  }, [found, shown, sort]);
  const matchCount = titles.reduce((n, t) => n + t.items.flat().length, 0);
  const unknown = (data?.rules || []).reduce(
    (n: number, r: Json) => n + (r.diagnostics?.unknown_count || 0),
    0,
  );
  const summary = data?.summary || {};
  // The exceptions behind the open title's protected matches, each once.
  const shields = [
    ...new Map(
      (open?.items.flat() || [])
        .flatMap((m) => (m.exceptions || []) as Json[])
        .map((e) => [`${e.rule}\n${e.item_key}`, e]),
    ).values(),
  ];
  function select(on: boolean) {
    setSelecting(on);
    setPicked(new Set());
  }
  const toggle = (key: string) =>
    setPicked((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const choose = (t: Title) => (selecting ? toggle(t.key) : setOpen(t));
  const allShown = titles.every((t) => picked.has(t.key));
  const pickShown = (on: boolean) =>
    setPicked((old) => {
      const next = new Set(old);
      for (const t of titles) on ? next.add(t.key) : next.delete(t.key);
      return next;
    });
  const protect = () =>
    work(async () => {
      setConfirm(false);
      const failed = new Set<string>();
      // ponytail: one request per title, in sequence; the endpoint takes one item and holds
      // the execution lock per call. Give the API a batch form if hundreds at once get slow.
      for (const t of chosen) {
        try {
          await api("/exceptions/add", {
            rule: "*",
            item_key: t.key,
            title: t.name,
          });
        } catch {
          failed.add(t.key);
        }
      }
      const added = chosen.length - failed.size;
      if (failed.size) setPicked(failed);
      else select(false);
      await loadPreview(doc.revision, true);
      if (failed.size)
        throw new Error(
          `${added} of ${chosen.length} added; ${failed.size} failed and ${failed.size === 1 ? "is" : "are"} still selected.`,
        );
      notify(`${plural(added, "exception")} added.`);
    });
  return (
    <>
      <Toolbar
        end={
          <>
            <label className="tool-select">
              <Search size={18} aria-hidden />
              <span className="sr-only">Search titles</span>
              <input
                type="search"
                placeholder="Search titles"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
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
            <ToolButton
              icon={ListChecks}
              label="Select"
              pressed={selecting}
              disabled={!all.length}
              onClick={() => select(!selecting)}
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
              {bytes(
                (summary.estimated_now_bytes || 0) +
                  (summary.estimated_after_grace_bytes || 0),
              )}{" "}
              reclaimable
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
            {(chips.length > 1 || states.length > 0) && (
              <div className="chips" role="group" aria-label="Filter titles">
                <button
                  className="chip"
                  aria-pressed={!shown}
                  onClick={() => setAct("")}
                >
                  All <span>{listed.length}</span>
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
                {states.map(([id, label, tone, hit]) => (
                  <button
                    key={id}
                    className={`chip ${tone}`}
                    aria-pressed={shown === id}
                    onClick={() => setAct(shown === id ? "" : id)}
                  >
                    {label} <span>{hit.length}</span>
                  </button>
                ))}
              </div>
            )}
            {!titles.length ? (
              <Empty icon={Clapperboard} title="Nothing matches right now">
                <p>
                  {query || filter
                    ? "No matched title fits this search or rule. Clear them to see everything."
                    : "Your rules found no titles. Open a rule to see which condition filters everything out."}
                </p>
              </Empty>
            ) : view === "table" ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {selecting && (
                        <th>
                          <input
                            type="checkbox"
                            aria-label="Select all shown titles"
                            checked={allShown}
                            onChange={() => pickShown(!allShown)}
                          />
                        </th>
                      )}
                      <th>Title</th>
                      <th>Rules</th>
                      <th>Next step</th>
                      <th className="num">Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {titles.map((t) => (
                      <tr
                        key={t.key}
                        className="media-card"
                        onClick={() => choose(t)}
                      >
                        {selecting && (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${t.name}`}
                              checked={picked.has(t.key)}
                              onChange={() => toggle(t.key)}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </td>
                        )}
                        <td>
                          {/* The click bubbles to the row, which opens or selects the title. */}
                          <button className="link">{t.name}</button>{" "}
                          <span className="hint">{unitLabel(t)}</span>
                          <Providers title={t} />
                        </td>
                        <td>
                          <span className="pills">
                            {[
                              ...new Set(t.items.flat().map((m) => m.rule)),
                            ].map((rule) => (
                              <Pill key={rule} tone={toneOf(rule)}>
                                {rule}
                              </Pill>
                            ))}
                          </span>
                        </td>
                        <td>{stepText(t.lead, ruleOf(t.lead.rule))}</td>
                        <td className="num">{bytes(t.size)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="poster-grid">
                {titles.map((t) => {
                  const m = t.lead;
                  const all = t.items.flat();
                  const img = all.find((x) => x.poster)?.poster;
                  const due = all.find((x) => x.due_at)?.due_at;
                  const unknownMatch = all.some((x) => x.matched === false);
                  const unit = unitLabel(t);
                  // A checkbox cannot live inside a button: in selection mode the card is its label.
                  const Card = selecting ? "label" : "button";
                  return (
                    <Card
                      className="media-card"
                      key={t.key}
                      onClick={selecting ? undefined : () => setOpen(t)}
                    >
                      <span className="poster">
                        {selecting && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${t.name}`}
                            checked={picked.has(t.key)}
                            onChange={() => toggle(t.key)}
                          />
                        )}
                        {img ? (
                          <img src={poster(img)} alt="" loading="lazy" />
                        ) : (
                          <span className="poster-empty">{t.name}</span>
                        )}
                        {guarded(m) ? (
                          <span className="poster-chip shielded">
                            <ShieldCheck size={13} aria-hidden /> Protected
                          </span>
                        ) : (
                          <span className={`poster-chip ${toneOf(m.rule)}`}>
                            {ACTIONS[ruleOf(m.rule)?.action]?.label ||
                              "No action"}
                          </span>
                        )}
                        {(due || unknownMatch) && (
                          <span className="corner">
                            {unknownMatch ? "Unknown" : relative(due)}
                          </span>
                        )}
                        {unit && <span className="unit">{unit}</span>}
                      </span>
                      <span className="card-body">
                        <strong>{t.name}</strong>
                        <span className="meta">
                          <span>{bytes(t.size)}</span>
                          <span>
                            {t.key.startsWith("sonarr") ? "series" : "movie"}
                          </span>
                        </span>
                        <Providers title={t} />
                        <span className="rules-line">
                          {[...new Set(all.map((x) => x.rule))].join(", ")}
                        </span>
                      </span>
                    </Card>
                  );
                })}
              </div>
            )}
          </>
        )}
        {chosen.length > 0 && (
          <div className="select-bar" role="group" aria-label="Selection">
            <strong role="status">{chosen.length} selected</strong>
            <button disabled={allShown} onClick={() => pickShown(true)}>
              Select all shown
            </button>
            <button onClick={() => setPicked(new Set())}>Clear</button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => setConfirm(true)}
            >
              <ShieldCheck size={15} aria-hidden /> Add exception
            </button>
          </div>
        )}
      </div>
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Protect ${plural(chosen.length, "title")} from every rule?`}
        footer={
          <>
            <button onClick={() => setConfirm(false)}>Cancel</button>
            <button className="primary" disabled={busy} onClick={protect}>
              Add {plural(chosen.length, "exception")}
            </button>
          </>
        }
      >
        <p>
          {chosen
            .slice(0, 5)
            .map((t) => t.name)
            .join(", ")}
          {chosen.length > 5 && ` and ${chosen.length - 5} more`}
        </p>
        <p className="hint">
          Every rule skips these titles from then on. Undo it on the Exceptions
          page.
        </p>
      </Modal>
      <Modal
        open={!!open}
        onClose={() => setOpen(null)}
        title={open?.name}
        wide
      >
        {open && (
          <div className="details">
            {open.items.flat().find((x) => x.poster) ? (
              <img
                className="details-poster"
                src={poster(
                  open.items.flat().find((x) => x.poster)!.poster,
                  "w500",
                )}
                alt=""
              />
            ) : null}
            <div>
              <p className="meta">
                {open.key.startsWith("sonarr") ? "series" : "movie"} ·{" "}
                {bytes(open.size)}
                {links(open.items[0][0]).map(([label, href]) => (
                  <a key={label} href={href} target="_blank" rel="noreferrer">
                    {label} <ExternalLink size={13} aria-hidden />
                  </a>
                ))}
              </p>
              {shields.length > 0 && (
                <div className="exclude-row">
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      work(async () => {
                        for (const e of shields)
                          await api("/exceptions/remove", {
                            rule: e.rule,
                            item_key: e.item_key,
                          });
                        setOpen(null);
                        await loadPreview(doc.revision, true);
                      })
                    }
                  >
                    <ShieldCheck size={15} aria-hidden /> Remove exception
                  </button>
                  <span className="hint">
                    An exception keeps rules from acting on this title. Without
                    it they act again from the next run.
                  </span>
                </div>
              )}
              {!open.items.flat().every(guarded) && (
                <div className="exclude-row">
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      work(async () => {
                        // The title's own key: the engine skips a series' seasons and episodes too.
                        await api("/exceptions/add", {
                          rule: "*",
                          item_key: open.key,
                          title: open.name,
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
              )}
              {open.items.map((ms) => (
                <section key={ms[0].key}>
                  {open.items.length > 1 && (
                    <h3 className="match-item">
                      {ms[0].title} <small>{bytes(ms[0].size_bytes)}</small>
                    </h3>
                  )}
                  {ms.map((m) => (
                    <article className="match" key={m.rule}>
                      <header>
                        <button
                          className="link"
                          onClick={() =>
                            go(`rules/${encodeURIComponent(m.rule)}`)
                          }
                        >
                          {m.rule}
                        </button>
                        {guarded(m) ? (
                          <Pill tone="grey">
                            <ShieldCheck size={13} aria-hidden /> Protected
                          </Pill>
                        ) : (
                          <Pill tone={toneOf(m.rule)}>{m.action}</Pill>
                        )}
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
                </section>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
