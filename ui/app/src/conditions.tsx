import { Fragment, useState, type ReactNode } from "react";
import {
  Clapperboard,
  Eye,
  FolderPlus,
  Inbox,
  ListChecks,
  Plus,
  Tv,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Json } from "./api";
import { durationText, list, splitDuration, splitSize, words } from "./lib";

type Kind =
  | "bool"
  | "duration"
  | "size"
  | "strings"
  | "range"
  | "rating"
  | "status"
  | "keep_latest"
  | "streaming"
  | "user"
  | "sources";

type LeafDef = {
  name: string;
  group: string;
  kind: Kind;
  init: unknown;
  needs?: string[];
  sonarrOnly?: boolean;
};

/** sources: configured list source names; absent where in_list is not allowed (feed lists). */
export type Ctx = { target: string; integrations: Json; sources?: string[] };

const GROUPS: { name: string; icon: LucideIcon; source: string }[] = [
  { name: "Library", icon: Clapperboard, source: "Radarr / Sonarr" },
  { name: "Streaming", icon: Tv, source: "JustWatch" },
  { name: "Watch history", icon: Eye, source: "Tautulli" },
  { name: "Requests", icon: Inbox, source: "Seerr" },
  { name: "Lists", icon: ListChecks, source: "Trakt / TMDB / Plex" },
];

const L = (
  name: string,
  group: string,
  kind: Kind,
  init: unknown,
  extra: Partial<LeafDef> = {},
): LeafDef => ({ name, group, kind, init, ...extra });
const T = ["tautulli"],
  S = ["seerr"];

export const LEAVES: LeafDef[] = [
  L("has_file", "Library", "bool", true),
  L("monitored", "Library", "bool", true),
  L("added_more_than", "Library", "duration", "90d"),
  L("added_less_than", "Library", "duration", "7d"),
  L("size_more_than", "Library", "size", "20GB"),
  L("size_less_than", "Library", "size", "1GB"),
  L("tag", "Library", "strings", "keep"),
  L("genre", "Library", "strings", "Documentary"),
  L("year", "Library", "range", { max: 2000 }),
  L("rating", "Library", "rating", { source: "tmdb", min: 7 }),
  L("status", "Library", "status", "ended", { sonarrOnly: true }),
  L("keep_latest", "Library", "keep_latest", { seasons: 1 }, { sonarrOnly: true }),
  L("streaming", "Streaming", "streaming", "my_providers"),
  L("not_watched_for", "Watch history", "duration", "60d", { needs: T }),
  L("watched_within", "Watch history", "duration", "7d", { needs: T }),
  L("watched_by", "Watch history", "user", "", { needs: T }),
  L("play_count", "Watch history", "range", { min: 1 }, { needs: T }),
  L("fully_watched", "Watch history", "bool", true, { needs: T }),
  L("fully_watched_by", "Watch history", "user", "", { needs: T }),
  L("requested_by", "Requests", "user", "", { needs: S }),
  L("requested_more_than", "Requests", "duration", "30d", { needs: S }),
  L("requested_less_than", "Requests", "duration", "7d", { needs: S }),
  L("requester_watched_more_than", "Requests", "duration", "30d", {
    needs: ["seerr", "tautulli"],
  }),
  L("in_list", "Lists", "sources", ""),
];
const BY_NAME = Object.fromEntries(LEAVES.map((l) => [l.name, l]));

const OFFERS: Record<string, string> = {
  flatrate: "subscription",
  free: "free",
  ads: "with ads",
  rent: "rent",
  buy: "buy",
};
const QUALITY: Record<string, string> = {
  "": "any quality",
  sd: "SD or better",
  hd: "HD or better",
  "4k": "4K",
};

export const keyOf = (node: Json | null | undefined) => Object.keys(node || {})[0] || "";
const isGroup = (k: string) => k === "all" || k === "any";

function streamingParts(v: unknown) {
  const o: Json = v === "my_providers" || typeof v !== "object" || !v ? {} : (v as Json);
  return {
    providers: o.providers ?? "my_providers",
    offers: list(o.monetization ?? "flatrate"),
    quality: (o.min_quality as string) || "",
  };
}

/** Mirrors `_range_label` in src/excludarr/conditions.py. */
function rangeText(v: Json, unit = "") {
  const { min, max } = v || {};
  const u = unit ? ` ${unit}${(max ?? min) === 1 ? "" : "s"}` : "";
  if (min != null && max != null) return `between ${min} and ${max}${u}`;
  if (min != null) return `at least ${min}${u}`;
  if (max != null) return `at most ${max}${u}`;
  return "any";
}

/** One leaf as an English predicate; mirrors the LEAVES labels in src/excludarr/conditions.py. */
export function phrase(name: string, v: any): string {
  switch (name) {
    case "has_file":
      return v ? "has a file" : "has no file";
    case "monitored":
      return v ? "is monitored" : "is not monitored";
    case "added_more_than":
      return `was added more than ${durationText(v)} ago`;
    case "added_less_than":
      return `was added less than ${durationText(v)} ago`;
    case "size_more_than":
      return `is larger than ${splitSize(v).join(" ")}`;
    case "size_less_than":
      return `is smaller than ${splitSize(v).join(" ")}`;
    case "tag":
      return `is tagged ${words(v) || "…"}`;
    case "genre":
      return `has genre ${words(v) || "…"}`;
    case "in_list":
      return `is on list ${list(v).join(" or ") || "…"}`;
    case "year":
      return v?.min != null && v?.max != null
        ? `was released between ${v.min} and ${v.max}`
        : v?.min != null
          ? `was released in ${v.min} or later`
          : `was released in ${v?.max ?? "…"} or earlier`;
    case "rating":
      return `is rated ${rangeText(v)} on ${v?.source === "imdb" ? "IMDb" : "TMDB"}`;
    case "status":
      return v === "ended" ? "belongs to an ended series" : "belongs to a continuing series";
    case "keep_latest": {
      const unit = "episodes" in (v || {}) ? "episodes" : "seasons";
      return `is not among the latest ${v?.[unit]} ${unit}`;
    }
    case "streaming": {
      const p = streamingParts(v);
      const where = p.providers === "my_providers" ? "my services" : words(p.providers);
      const q = p.quality ? ` in ${QUALITY[p.quality]}` : "";
      return `is streaming on ${where} (${p.offers.map((o) => OFFERS[o] || o).join(", ")})${q}`;
    }
    case "not_watched_for":
      return `has not been watched for ${durationText(v)}`;
    case "watched_within":
      return `was watched in the last ${durationText(v)}`;
    case "watched_by":
      return `was watched by ${v || "…"}`;
    case "play_count":
      return `was played ${rangeText(v, "time")}`;
    case "fully_watched":
      return v ? "is fully watched" : "is not fully watched";
    case "fully_watched_by":
      return `was fully watched by ${v || "…"}`;
    case "requested_by":
      return `was requested by ${v || "…"}`;
    case "requested_more_than":
      return `was requested more than ${durationText(v)} ago`;
    case "requested_less_than":
      return `was requested less than ${durationText(v)} ago`;
    case "requester_watched_more_than":
      return `has not been watched by its requester for ${durationText(v)}`;
  }
  return `${name.replaceAll("_", " ")} ${JSON.stringify(v)}`;
}

const USER_VERB: Record<string, string> = {
  watched_by: "was watched by",
  fully_watched_by: "was fully watched by",
};

function negate(text: string) {
  if (/^(is|was) not /.test(text)) return text.replace(/^(is|was) not /, "$1 ");
  if (/^has no /.test(text)) return text.replace(/^has no /, "has a ");
  if (/^has not /.test(text)) return text.replace(/^has not /, "has ");
  if (/^(is|was) /.test(text)) return text.replace(/^(is|was) /, "$1 not ");
  if (/^has /.test(text)) return text.replace(/^has /, "does not have ");
  return `does not match “${text}”`;
}

/** Render a condition tree as an English clause; negation is folded into the verb. */
export function describe(node: Json | undefined, neg = false, top = true): ReactNode {
  const k = keyOf(node);
  if (!node || !k) return <span className="phrase">…</span>;
  if (k === "not") return describe(node.not, !neg, top);
  if (isGroup(k)) {
    const kids: Json[] = node[k] || [];
    // De Morgan keeps the sentence readable: not(all) = any of the negations.
    const joiner = (k === "all") !== neg ? " and " : " or ";
    return (
      <>
        {!top && kids.length > 1 && "("}
        {kids.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && joiner}
            {describe(c, neg, false)}
          </Fragment>
        ))}
        {!top && kids.length > 1 && ")"}
      </>
    );
  }
  const text = phrase(k, node[k]);
  return <span className="phrase">{neg ? negate(text) : text}</span>;
}

/* ----------------------------------------------------------------- editors */

function Num({
  value,
  onChange,
  label,
  min,
  step = "1",
  placeholder,
}: {
  value: number | undefined | null;
  onChange: (v: number | undefined) => void;
  label: string;
  min?: number;
  step?: string;
  placeholder?: string;
}) {
  return (
    <input
      className="inline num"
      type="number"
      aria-label={label}
      min={min}
      step={step}
      placeholder={placeholder}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
    />
  );
}

function Sel({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: Record<string, string>;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <select
      className="inline"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {Object.entries(options).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );
}

function Txt({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
}) {
  return (
    <input
      className="inline txt"
      aria-label={label}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

const csv = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

function Duration({ value, set, label }: { value: unknown; set: (v: string) => void; label: string }) {
  const [n, u] = splitDuration(value);
  return (
    <>
      <Num value={n} min={1} label={`${label} amount`} onChange={(x) => set(`${x ?? 1}${u}`)} />
      <Sel
        value={u}
        label={`${label} unit`}
        options={{ h: "hours", d: "days", w: "weeks" }}
        onChange={(x) => set(`${n}${x}`)}
      />
    </>
  );
}

function Range({ value, set, label }: { value: Json; set: (v: Json) => void; label: string }) {
  const put = (k: string, x: number | undefined) => {
    const next = { ...value };
    if (x === undefined) delete next[k];
    else next[k] = x;
    set(next);
  };
  return (
    <>
      <span>from</span>
      <Num value={value?.min} step="any" placeholder="any" label={`${label} minimum`} onChange={(x) => put("min", x)} />
      <span>to</span>
      <Num value={value?.max} step="any" placeholder="any" label={`${label} maximum`} onChange={(x) => put("max", x)} />
    </>
  );
}

function LeafControls({ name, v, set, sources = [] }: { name: string; v: any; set: (v: unknown) => void; sources?: string[] }) {
  const def = BY_NAME[name];
  switch (def?.kind) {
    case "bool": {
      const [yes, no] =
        name === "has_file"
          ? ["has a file", "has no file"]
          : name === "monitored"
            ? ["is monitored", "is not monitored"]
            : ["is fully watched", "is not fully watched"];
      return (
        <Sel
          value={String(!!v)}
          label="Condition value"
          options={{ true: yes, false: no }}
          onChange={(x) => set(x === "true")}
        />
      );
    }
    case "duration": {
      const [before, after] = {
        added_more_than: ["was added more than", "ago"],
        added_less_than: ["was added less than", "ago"],
        not_watched_for: ["has not been watched for", ""],
        watched_within: ["was watched in the last", ""],
        requested_more_than: ["was requested more than", "ago"],
        requested_less_than: ["was requested less than", "ago"],
        requester_watched_more_than: ["has not been watched by its requester for", ""],
      }[name] || [name, ""];
      return (
        <>
          <span>{before}</span>
          <Duration value={v} set={set} label="Duration" />
          {after && <span>{after}</span>}
        </>
      );
    }
    case "size": {
      const [n, u] = splitSize(v);
      return (
        <>
          <span>is {name === "size_more_than" ? "larger" : "smaller"} than</span>
          <Num value={n} min={0} step="any" label="Size" onChange={(x) => set(`${x ?? 0}${u}`)} />
          <Sel value={u} label="Size unit" options={{ MB: "MB", GB: "GB", TB: "TB" }} onChange={(x) => set(`${n}${x}`)} />
        </>
      );
    }
    case "strings":
      return (
        <>
          <span>{name === "tag" ? "is tagged" : "has genre"}</span>
          <Txt
            value={list(v).join(", ")}
            label={name === "tag" ? "Tags" : "Genres"}
            placeholder={name === "tag" ? "keep" : "Drama, Anime"}
            onChange={(x) => {
              const items = csv(x);
              set(items.length === 1 ? items[0] : items.length ? items : x);
            }}
          />
          {list(v).length > 1 && <span className="hint">any of these</span>}
        </>
      );
    case "sources": {
      const chosen = list(v);
      const toggle = (s: string, on: boolean) => {
        const next = on ? [...chosen, s] : chosen.filter((x) => x !== s);
        set(next.length === 1 ? next[0] : next);
      };
      return (
        <>
          <span>is on list</span>
          {[...new Set([...sources, ...chosen])].map((s) => (
            <label className="check" key={s}>
              <input
                type="checkbox"
                checked={chosen.includes(s)}
                disabled={chosen.length === 1 && chosen[0] === s}
                title={chosen.length === 1 && chosen[0] === s ? "Pick another list first, or remove the condition" : undefined}
                onChange={(e) => toggle(s, e.target.checked)}
              />
              {s}
            </label>
          ))}
          {chosen.length > 1 && <span className="hint">any of these</span>}
        </>
      );
    }
    case "range":
      return (
        <>
          <span>{name === "year" ? "was released" : "was played"}</span>
          <Range value={v} set={set} label={name === "year" ? "Year" : "Play count"} />
          {name === "play_count" && <span>times</span>}
        </>
      );
    case "rating":
      return (
        <>
          <span>is rated</span>
          <Range value={v} set={(r) => set({ source: v?.source || "tmdb", ...r })} label="Rating" />
          <span>on</span>
          <Sel value={v?.source || "tmdb"} label="Rating source" options={{ tmdb: "TMDB", imdb: "IMDb" }} onChange={(x) => set({ ...v, source: x })} />
        </>
      );
    case "status":
      return (
        <>
          <span>belongs to</span>
          <Sel value={v} label="Series status" options={{ ended: "an ended series", continuing: "a continuing series" }} onChange={set} />
        </>
      );
    case "keep_latest": {
      const unit = "episodes" in (v || {}) ? "episodes" : "seasons";
      return (
        <>
          <span>is not among the latest</span>
          <Num value={v?.[unit]} min={1} label="How many to keep" onChange={(x) => set({ [unit]: x ?? 1 })} />
          <Sel value={unit} label="Keep unit" options={{ seasons: "seasons", episodes: "episodes" }} onChange={(x) => set({ [x]: v?.[unit] ?? 1 })} />
        </>
      );
    }
    case "user":
      return (
        <>
          <span>{USER_VERB[name] ?? "was requested by"}</span>
          <Txt value={v || ""} label="User name" placeholder="user name" onChange={set} />
        </>
      );
    case "streaming": {
      const p = streamingParts(v);
      const write = (next: Partial<typeof p>) => {
        const q = { ...p, ...next };
        const shorthand =
          q.providers === "my_providers" && q.offers.join() === "flatrate" && !q.quality;
        if (shorthand) return set("my_providers");
        const out: Json = { providers: q.providers };
        if (q.offers.join() !== "flatrate") out.monetization = q.offers;
        if (q.quality) out.min_quality = q.quality;
        set(out);
      };
      const specific = p.providers !== "my_providers";
      return (
        <>
          <span>is streaming on</span>
          <Sel
            value={specific ? "specific" : "my_providers"}
            label="Streaming services"
            options={{ my_providers: "my services", specific: "these services:" }}
            onChange={(x) => write({ providers: x === "my_providers" ? "my_providers" : [] })}
          />
          {specific && (
            <Txt
              value={list(p.providers).join(", ")}
              label="Service names"
              placeholder="Netflix, Disney Plus"
              onChange={(x) => write({ providers: csv(x) })}
            />
          )}
          <span>as</span>
          <span className="offers" role="group" aria-label="Offer types">
            {Object.entries(OFFERS).map(([k, label]) => {
              const on = p.offers.includes(k);
              return (
                <button
                  type="button"
                  key={k}
                  className="offer"
                  aria-pressed={on}
                  onClick={() => {
                    const offers = on ? p.offers.filter((o) => o !== k) : [...p.offers, k];
                    if (offers.length) write({ offers });
                  }}
                >
                  {label}
                </button>
              );
            })}
          </span>
          <span>in</span>
          <Sel value={p.quality} label="Minimum quality" options={QUALITY} onChange={(x) => write({ quality: x })} />
        </>
      );
    }
  }
  return (
    <>
      <span>{name.replaceAll("_", " ")}</span>
      <Txt
        value={JSON.stringify(v)}
        label="Raw value"
        onChange={(x) => {
          try {
            set(JSON.parse(x));
          } catch {
            /* keep typing */
          }
        }}
      />
    </>
  );
}

/* ----------------------------------------------------------------- builder */

function Picker({ ctx, onPick, onClose }: { ctx: Ctx; onPick: (n: Json) => void; onClose: () => void }) {
  return (
    <div className="picker" role="dialog" aria-label="Choose a condition" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      {GROUPS.map((g) => {
        const leaves = LEAVES.filter(
          (l) =>
            l.group === g.name &&
            (!l.sonarrOnly || ctx.target === "sonarr") &&
            (l.kind !== "sources" || ctx.sources),
        );
        if (!leaves.length) return null;
        return (
          <div className="picker-group" key={g.name}>
            <h4>
              <g.icon size={16} aria-hidden /> {g.name} <small>{g.source}</small>
            </h4>
            {leaves.map((l) => {
              const missing = (l.needs || []).filter((n) => !ctx.integrations?.[n]);
              const noSources = l.kind === "sources" && !ctx.sources?.length;
              const init = l.kind === "sources" ? ctx.sources?.[0] || "" : l.init;
              return (
                <button
                  type="button"
                  key={l.name}
                  disabled={missing.length > 0 || noSources}
                  onClick={() => onPick({ [l.name]: structuredClone(init) })}
                >
                  <span>{phrase(l.name, init).replace(/ by $/, " by …")}</span>
                  {missing.length > 0 && (
                    <small>Connect {missing.map((m) => m[0].toUpperCase() + m.slice(1)).join(" + ")}</small>
                  )}
                  {noSources && <small>Add a source on the Lists page first</small>}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function AddBar({ ctx, onAdd, allowGroup }: { ctx: Ctx; onAdd: (n: Json) => void; allowGroup: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="add-bar">
        <button type="button" className="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Plus size={16} aria-hidden /> Add condition
        </button>
        {allowGroup && (
          <button type="button" className="ghost" onClick={() => onAdd({ any: [{ has_file: true }] })}>
            <FolderPlus size={16} aria-hidden /> Add “either/or” group
          </button>
        )}
      </div>
      {open && (
        <Picker
          ctx={ctx}
          onClose={() => setOpen(false)}
          onPick={(n) => {
            onAdd(n);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function Rows({
  items,
  mode,
  onItems,
  ctx,
  depth,
}: {
  items: Json[];
  mode: string;
  onItems: (items: Json[]) => void;
  ctx: Ctx;
  depth: number;
}) {
  return (
    <>
      <ol className="rows">
        {items.map((node, i) => (
          <Row
            key={i}
            node={node}
            connector={i === 0 ? "" : mode === "all" ? "and" : "or"}
            ctx={ctx}
            depth={depth}
            onChange={(n) => onItems(items.map((o, j) => (i === j ? n : o)))}
            onRemove={() => onItems(items.filter((_, j) => j !== i))}
          />
        ))}
      </ol>
      <AddBar ctx={ctx} allowGroup={depth < 2} onAdd={(n) => onItems([...items, n])} />
    </>
  );
}

function Row({
  node,
  connector,
  ctx,
  depth,
  onChange,
  onRemove,
}: {
  node: Json;
  connector: string;
  ctx: Ctx;
  depth: number;
  onChange: (n: Json) => void;
  onRemove: () => void;
}) {
  const negated = keyOf(node) === "not";
  const inner: Json = negated ? node.not : node;
  const k = keyOf(inner);
  const setInner = (n: Json) => onChange(negated ? { not: n } : n);
  const notToggle = (
    <button
      type="button"
      className="not-toggle"
      aria-pressed={negated}
      title={negated ? "Stop inverting this condition" : "Invert this condition"}
      onClick={() => onChange(negated ? inner : { not: inner })}
    >
      {negated ? "Inverted" : "Invert"}
    </button>
  );
  const remove = (
    <button type="button" className="icon-only" aria-label="Remove condition" onClick={onRemove}>
      <X size={16} aria-hidden />
    </button>
  );
  const Icon = GROUPS.find((g) => g.name === BY_NAME[k]?.group)?.icon || Clapperboard;
  return (
    <li className="row-wrap">
      <span className="connector" aria-hidden={!connector}>
        {connector}
      </span>
      {isGroup(k) ? (
        <div className={"group" + (negated ? " negated" : "")}>
          <div className="group-head">
            {negated && <span className="not-tag">not</span>}
            <span>
              <Sel
                value={k}
                label="Group mode"
                options={{ all: "all", any: "any" }}
                onChange={(m) => setInner({ [m]: inner[k] })}
              />{" "}
              of these
            </span>
            {notToggle}
            {remove}
          </div>
          <Rows
            items={inner[k] || []}
            mode={k}
            ctx={ctx}
            depth={depth + 1}
            onItems={(items) => setInner({ [k]: items })}
          />
        </div>
      ) : (
        <div className={"cond" + (negated ? " negated" : "")}>
          <Icon size={18} className="cond-icon" aria-hidden />
          <span className="sentence">
            {negated && <span className="not-tag">not</span>}
            <LeafControls name={k} v={inner[k]} set={(v) => setInner({ [k]: v })} sources={ctx.sources} />
          </span>
          {notToggle}
          {remove}
        </div>
      )}
    </li>
  );
}

/** Editor for a rule's `when`: a top-level all/any list, collapsed back to YAML shape. */
export function WhenBuilder({ value, onChange, ctx, noun }: { value: Json; onChange: (v: Json) => void; ctx: Ctx; noun: string }) {
  const k = keyOf(value);
  const mode = isGroup(k) ? k : "all";
  const items: Json[] = isGroup(k) ? value[k] : k ? [value] : [];
  const write = (m: string, its: Json[]) => onChange(its.length === 1 && m === "all" ? its[0] : { [m]: its });
  return (
    <div className="builder">
      <p className="builder-lead">
        Match each {noun} that meets{" "}
        <Sel value={mode} label="Match mode" options={{ all: "all", any: "any" }} onChange={(m) => write(m, items)} /> of
        these conditions:
      </p>
      <Rows items={items} mode={mode} ctx={ctx} depth={0} onItems={(its) => write(mode, its)} />
      {!items.length && <p className="hint">Add at least one condition.</p>}
    </div>
  );
}

/** Editor for `unless`: a list where any match skips the title. */
export function UnlessBuilder({ value, onChange, ctx }: { value: Json[] | undefined; onChange: (v: Json[] | undefined) => void; ctx: Ctx }) {
  const items = value || [];
  return (
    <div className="builder">
      <p className="builder-lead">Skip it when any of these is true:</p>
      <Rows items={items} mode="any" ctx={ctx} depth={1} onItems={(its) => onChange(its.length ? its : undefined)} />
    </div>
  );
}
