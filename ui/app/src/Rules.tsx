import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Ban,
  Eye,
  EyeOff,
  Film,
  ListChecks,
  Play,
  Plus,
  Tag,
  Trash2,
  Tv,
} from "lucide-react";
import { api, type Json } from "./api";
import type { Shared } from "./types";
import { describe, UnlessBuilder, WhenBuilder } from "./conditions";
import {
  ACTIONS,
  actionText,
  bytes,
  durationText,
  itemNoun,
  relative,
  scheduleText,
  splitDuration,
  stepText,
  sourcesFor,
  when,
} from "./lib";
import { Empty, Field, Mark, Modal, Pill, Section, Segmented, Toolbar, ToolButton } from "./ui";
import { acts, Evidence, groupMatches, poster } from "./Library";
import { clearPreview } from "./preview";

const ACTION_ICONS = { delete_files: Trash2, delete: Ban, unmonitor: EyeOff, monitor: Eye, tag: Tag, import_exclusion: ListChecks };

export function status(rule: Json): [string, "violet" | "amber" | "green"] {
  if (rule.preview !== false) return ["Preview only", "violet"];
  if (rule.enabled === false) return ["Paused", "amber"];
  return ["Active", "green"];
}

function Sentence({ rule }: { rule: Json }) {
  const grace = rule.grace_period && splitDuration(rule.grace_period)[0] > 0;
  return (
    <p className="rule-sentence">
      For each {itemNoun(rule)} in {rule.target === "sonarr" ? "Sonarr" : "Radarr"} that {describe(rule.when)}
      {rule.unless?.length ? <>, unless it {describe({ any: rule.unless })}</> : null}:{" "}
      <strong className={`act ${ACTIONS[rule.action]?.tone || ""}`}>{actionText(rule)}</strong>
      {grace ? ` after a ${durationText(rule.grace_period)} grace period` : " right away"}.
    </p>
  );
}

export const count = (n: number) => `${n} ${n === 1 ? "title" : "titles"}`;

/** Why a rule cannot run now, or "" when it can. The server enforces the same rule. */
export function runBlocked(rule: Json) {
  if (rule.preview !== false) return "Activate this rule before running it.";
  return rule.enabled === false ? "This rule is paused. Enable it before running it." : "";
}

/** Whether the rule's action removes files, so its titles free up space. */
export const freesSpace = (rule: Json) => rule.action === "delete_files" || (rule.action === "delete" && !!rule.delete_files);

/** Preview one saved rule, confirm, then execute it right away. */
function RunNow({ rule, blocked, busy, work, notify }: Pick<Shared, "busy" | "work" | "notify"> & { rule: Json; blocked: string }) {
  const [preview, setPreview] = useState<Json | null>(null);
  const matches: Json[] = (preview?.rules?.find((r: Json) => r.name === rule.name)?.matches || []).filter(acts);
  const step = (name: string) => matches.filter((m) => m.next_step === name);
  const now = step("execute");
  const frees = freesSpace(rule);
  return (
    <>
      <button
        type="button"
        className="secondary run-now"
        disabled={busy || !!blocked}
        title={blocked || undefined}
        onClick={() => work(async () => setPreview(await api("/preview", { rule: rule.name })))}
      >
        <Play size={16} aria-hidden /> Run now
      </button>
      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        title={`Run “${rule.name}” now?`}
        footer={
          <>
            <button type="button" onClick={() => setPreview(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() =>
                work(async () => {
                  try {
                    const r = await api("/rules/run", { name: rule.name, revision: preview!.revision, confirmed: true });
                    const parts = [`${r.executed} done`, `${r.queued} added to the grace queue`];
                    if (r.failed) parts.push(`${r.failed} failed (see Activity)`);
                    if (r.warnings) parts.push(`${r.warnings} ${r.warnings === 1 ? "warning" : "warnings"}`);
                    notify(`“${rule.name}” ran: ${parts.join(", ")}.`);
                  } finally {
                    // Also after an error: some actions may have completed, and the banner is behind the dialog.
                    clearPreview();
                    setPreview(null);
                  }
                })
              }
            >
              {busy ? "Running…" : "Run now"}
            </button>
          </>
        }
      >
        <ul className="run-steps">
          <li>
            <strong>
              {ACTIONS[rule.action]?.label || rule.action} now: {count(now.length)}
              {now.length && frees ? ` · ${bytes(now.reduce((n, m) => n + (m.size_bytes || 0), 0))}` : ""}
            </strong>
          </li>
          {step("queue").length > 0 && <li>Enter the grace queue: {count(step("queue").length)}</li>}
          {step("wait").length > 0 && <li>Keep waiting in the grace queue: {count(step("wait").length)}</li>}
        </ul>
        <p className="help">This changes your real library. The rule is checked again when it runs; its schedule stays the same.</p>
      </Modal>
    </>
  );
}

export function Rules(props: Shared & { route: string[] }) {
  const { doc, go, route, busy, work, notify } = props;
  const rules: Json[] = doc.data.rules || [];
  // Looked up once per route: saving a new name must not close the editor.
  const index = useMemo(() => (route[0] === "new" ? null : rules.findIndex((r) => r.name === route[0])), [route[0]]);
  if (route[0]) {
    if (index === -1)
      return (
        <div className="content">
          <Empty icon={ListChecks} title="Rule not found">
            <button className="primary" onClick={() => go("rules")}>
              Back to rules
            </button>
          </Empty>
        </div>
      );
    return <Editor key={route[0]} {...props} index={index} />;
  }
  return (
    <>
      <Toolbar>
        <ToolButton icon={Plus} label="New rule" onClick={() => go("rules/new")} />
        <ToolButton icon={Play} label="Preview all" disabled={!rules.length} onClick={() => go("library")} />
      </Toolbar>
      <div className="content">
        {rules.length ? (
          <>
            <p className="stats">Rules run from top to bottom. A title removed by an earlier rule is skipped by later ones.</p>
            <ol className="rule-list">
              {rules.map((r, i) => {
                const [label, tone] = status(r);
                const Icon = r.target === "sonarr" ? Tv : Film;
                return (
                  <li key={r.name} className="rule-row">
                    <span className="order">{i + 1}</span>
                    <span className="rule-main">
                      <span className="rule-title">
                        <Icon size={18} aria-hidden />
                        <a className="rule-link" href={`#/rules/${encodeURIComponent(r.name)}`}>{r.name}</a>
                        <Pill tone={ACTIONS[r.action]?.tone}>{ACTIONS[r.action]?.label || r.action}</Pill>
                      </span>
                      <Sentence rule={r} />
                      {r.schedule && <span className="meta">{scheduleText(r.schedule)}</span>}
                    </span>
                    <span className="rule-side">
                      <Pill tone={tone}>{label}</Pill>
                      <RunNow rule={r} blocked={runBlocked(r)} busy={busy} work={work} notify={notify} />
                    </span>
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <Empty icon={ListChecks} title="Give your library its first rule">
            <p>Describe what should leave in plain words, preview the exact titles, then activate it.</p>
            <button className="primary" onClick={() => go("rules/new")}>
              New rule
            </button>
          </Empty>
        )}
      </div>
    </>
  );
}

function Editor({ doc, save, work, busy, go, accept, notify, index: initialIndex }: Shared & { index: number | null }) {
  const rules: Json[] = doc.data.rules || [];
  const integrations = doc.data.integrations || {};
  const [index, setIndex] = useState(initialIndex);
  const saved = index === null ? null : rules[index];
  const [draft, setDraft] = useState<Json>(
    () =>
      structuredClone(saved) || {
        name: "",
        target: integrations.radarr || !integrations.sonarr ? "radarr" : "sonarr",
        preview: true,
        action: "delete_files",
        grace_period: "14d",
        when: { all: [{ has_file: true }, { streaming: "my_providers" }] },
        unless: [{ tag: "keep" }],
      },
  );
  const [preview, setPreview] = useState<Json | null>(null);
  const [confirm, setConfirm] = useState<"" | "activate" | "keep" | "delete">("");
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const ctx = { target: draft.target, integrations, sources: sourcesFor(draft.target, doc.data.list_proxy?.sources) };
  function change(patch: Json) {
    setDraft({ ...draft, preview: draft.preview, ...patch });
    setPreview(null);
  }
  async function persist(next = draft) {
    // The server only accepts a changed rule in preview mode; it needs a new activation.
    if (dirty && next.preview === false) {
      next = { ...next, preview: true };
      setDraft(next);
    }
    const list = [...rules];
    const i = index ?? list.length;
    list[i] = next;
    await save({ rules: list });
    setIndex(i);
    history.replaceState(null, "", `#/rules/${encodeURIComponent(next.name)}`);
  }
  async function saveAndPreview() {
    const wasActive = dirty && saved?.preview === false;
    await persist();
    setPreview(await api("/preview", { rule: draft.name }));
    // The save put an active rule in preview; ask right away whether it stays active.
    if (wasActive) setConfirm("keep");
  }
  function toggleActive(active: boolean) {
    work(async () => {
      if (active) {
        await saveAndPreview();
        setConfirm("activate");
      } else {
        // Deactivate the saved rule only; unsaved edits stay in the form.
        await persist({ ...saved, preview: true });
        setDraft({ ...draft, preview: true });
      }
    });
  }
  const report = preview?.rules?.find((r: Json) => r.name === draft.name);
  // Matches an exception protects are a Library concern: the rule would not act on them.
  const titles = groupMatches(preview ? { rules: [report].filter(Boolean) } : null).filter(
    (ms) => ms[0].next_step !== "protected",
  );
  const [statusLabel, statusTone] = status(draft);
  const grace = splitDuration(draft.grace_period);
  const blocked = runBlocked(saved || draft) || (dirty ? "Save your changes before running this rule." : "");
  return (
    <>
      <Toolbar
        end={
          index !== null && (
            <ToolButton icon={Trash2} label="Delete" onClick={() => setConfirm("delete")} />
          )
        }
      >
        <ToolButton icon={ArrowLeft} label="Rules" onClick={() => go("rules")} />
      </Toolbar>
      <div className="content editor">
        <form
          id="rule-form"
          className="editor-main"
          onSubmit={(e) => {
            e.preventDefault();
            work(() => (dirty && saved?.preview === false ? saveAndPreview() : persist()));
          }}
        >
          <Section title="Rule">
            <Field label="Name" htmlFor="rule-name">
              <input id="rule-name" required value={draft.name} onChange={(e) => change({ name: e.target.value })} placeholder="Streaming movies" />
            </Field>
            <Field label="Library">
              <Segmented
                label="Library"
                value={draft.target}
                options={[
                  ["radarr", <><Film size={16} aria-hidden /> Movies · Radarr</>],
                  ["sonarr", <><Tv size={16} aria-hidden /> Series · Sonarr</>],
                ]}
                onChange={(target) => {
                  const next = { ...draft, target, level: target === "sonarr" ? "season" : undefined };
                  if (target === "radarr") delete next.level;
                  setDraft(next);
                  setPreview(null);
                }}
              />
            </Field>
            {draft.target === "sonarr" && (
              <Field label="Evaluate each" help="Season is the usual choice: it lets a rule remove old seasons while keeping the series.">
                <Segmented
                  label="Evaluate each"
                  value={draft.level || "season"}
                  options={[
                    ["series", "Series"],
                    ["season", "Season"],
                    ["episode", "Episode"],
                  ]}
                  onChange={(level) => change({ level })}
                />
              </Field>
            )}
          </Section>
          <Section title="When">
            <WhenBuilder value={draft.when} noun={itemNoun(draft)} ctx={ctx} onChange={(when) => change({ when })} />
          </Section>
          <Section title="Unless">
            <UnlessBuilder
              value={draft.unless}
              ctx={ctx}
              onChange={(unless) => {
                const next = { ...draft, unless };
                if (!unless) delete next.unless;
                setDraft(next);
                setPreview(null);
              }}
            />
          </Section>
          <Section title="Then">
            <div className="actions-grid" role="radiogroup" aria-label="Action">
              {Object.entries(ACTIONS).map(([key, a]) => {
                const Icon = ACTION_ICONS[key as keyof typeof ACTION_ICONS];
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={draft.action === key}
                    className={`action-option ${a.tone}`}
                    key={key}
                    onClick={() => change({ action: key })}
                  >
                    <Icon size={20} aria-hidden />
                    <strong>{a.label}</strong>
                    <span>{a.help}</span>
                  </button>
                );
              })}
            </div>
            {draft.action === "tag" && (
              <Field label="Tag" htmlFor="rule-tag">
                <input id="rule-tag" required value={draft.tag || ""} onChange={(e) => change({ tag: e.target.value })} placeholder="leaving-soon" />
              </Field>
            )}
            {draft.action === "delete" && (
              <Field label="Also">
                <label className="check">
                  <input type="checkbox" checked={!!draft.delete_files} onChange={(e) => change({ delete_files: e.target.checked })} />
                  Delete the media files
                </label>
                <label className="check">
                  <input type="checkbox" checked={!!draft.import_exclusion} onChange={(e) => change({ import_exclusion: e.target.checked })} />
                  Add an import exclusion so lists do not add it again
                </label>
              </Field>
            )}
            {draft.action === "monitor" && (
              <Field label="Also">
                <label className="check">
                  <input type="checkbox" checked={!!draft.search} onChange={(e) => change({ search: e.target.checked })} />
                  Search for it right away
                </label>
              </Field>
            )}
            <Field label="Grace period" help="Matches wait in the grace queue first, where you can rescue them.">
              <div className="inline-fields">
                <select
                  aria-label="When to act"
                  value={grace[0] > 0 ? "wait" : "now"}
                  onChange={(e) => change({ grace_period: e.target.value === "now" ? "0" : "14d" })}
                >
                  <option value="now">Act right away</option>
                  <option value="wait">Wait first</option>
                </select>
                {grace[0] > 0 && (
                  <>
                    <input
                      type="number"
                      min={1}
                      aria-label="Grace amount"
                      className="short"
                      value={grace[0]}
                      onChange={(e) => change({ grace_period: `${Math.max(1, Number(e.target.value) || 1)}${grace[1]}` })}
                    />
                    <select aria-label="Grace unit" value={grace[1]} onChange={(e) => change({ grace_period: `${grace[0]}${e.target.value}` })}>
                      <option value="h">hours</option>
                      <option value="d">days</option>
                      <option value="w">weeks</option>
                    </select>
                  </>
                )}
              </div>
            </Field>
            {integrations.plex && (
              <Field label="Plex">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!draft.leaving_soon_collection}
                    onChange={(e) => change({ leaving_soon_collection: e.target.checked })}
                  />
                  Show queued titles in the Leaving Soon collection
                </label>
              </Field>
            )}
          </Section>
          <Section title="Schedule">
            <ScheduleFields value={draft.schedule} onChange={(schedule) => change({ schedule })} />
            <Field label="Enabled" help="Turn this off to pause the rule. The Active checkbox decides whether it may change your library.">
              <label className="check">
                <input type="checkbox" checked={draft.enabled !== false} onChange={(e) => change({ enabled: e.target.checked })} />
                Run this rule
              </label>
            </Field>
          </Section>
        </form>
        <aside className="editor-side">
          <div className="side-panel">
            <div className="side-head">
              <h2>In plain words</h2>
              <Pill tone={statusTone}>{statusLabel}</Pill>
            </div>
            <Sentence rule={draft} />
            <p className="meta">{scheduleText(draft.schedule)}</p>
            <NextRuns cron={draft.schedule} timezone={doc.data.scheduler?.timezone} />
            <label className="check">
              <input
                type="checkbox"
                checked={draft.preview === false}
                disabled={busy || !draft.name}
                onChange={(e) => toggleActive(e.target.checked)}
              />
              <strong>Active</strong>
            </label>
            <p className="help">
              {draft.preview !== false
                ? "Preview only: this rule reports matches but never changes your library. Turning on Active saves it and shows the matches before you confirm."
                : draft.enabled === false
                  ? "Paused: activated, but scheduled runs skip it."
                  : "Active: scheduled runs perform the action after the grace period."}
            </p>
            <div className="side-actions">
              <button
                type="button"
                className="primary"
                disabled={busy || !draft.name}
                onClick={() => work(saveAndPreview)}
              >
                <Play size={16} aria-hidden /> Save and preview
              </button>
              <button type="submit" form="rule-form" className="secondary" disabled={busy}>
                Save
              </button>
              {saved && <RunNow rule={saved} blocked={blocked} busy={busy} work={work} notify={notify} />}
            </div>
            {saved && blocked && <p className="help">Run now: {blocked}</p>}
            <p className="meta">{busy ? "Working…" : dirty ? (saved?.preview === false ? "Unsaved changes. Saving shows the new matches and asks whether to keep this rule active." : "Unsaved changes.") : preview ? "Preview reflects the saved rule." : "Saved."}</p>
          </div>
          {preview && (
            <div className="side-panel">
              <div className="side-head">
                <h2>Preview</h2>
                <span className="meta">
                  {titles.length} {titles.length === 1 ? "title" : "titles"} · {bytes(titles.reduce((n, ms) => n + (ms[0].size_bytes || 0), 0))}
                </span>
              </div>
              {report?.diagnostics?.condition_counts && (
                <table className="funnel">
                  <caption className="sr-only">Titles per condition</caption>
                  <thead>
                    <tr>
                      <th>Condition</th>
                      <th className="num">
                        <span className="result">
                          <Mark result={true} /> Match
                        </span>
                      </th>
                      <th className="num">
                        <span className="result">
                          <Mark result={null} /> Unknown
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(report.diagnostics.condition_counts as Record<string, number[]>).map(([label, [yes, unknown]]) => (
                      <tr key={label}>
                        <td>{label}</td>
                        <td className="num">{yes}</td>
                        <td className="num">{unknown || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <ul className="preview-list">
                {titles.map((ms) => {
                  const m = ms[0];
                  return (
                    <li key={m.key}>
                      <details>
                        <summary>
                          {m.poster ? <img src={poster(m.poster, "w92")} alt="" /> : <span className="thumb-empty" />}
                          <span>
                            <strong>{m.title}</strong>
                            <small>
                              {bytes(m.size_bytes)} · {stepText(m)}
                            </small>
                          </span>
                        </summary>
                        <Evidence items={m.evidence || []} unknown={m.matched === false} />
                      </details>
                    </li>
                  );
                })}
                {!titles.length && <li className="hint">No titles match. The table above shows where they drop out.</li>}
              </ul>
            </div>
          )}
        </aside>
      </div>
      <Modal
        open={confirm === "activate" || confirm === "keep"}
        onClose={() => setConfirm("")}
        title={confirm === "keep" ? "Keep this rule active?" : "Activate this rule?"}
        footer={
          <>
            <button onClick={() => setConfirm("")}>{confirm === "keep" ? "Leave in preview" : "Cancel"}</button>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                work(async () => {
                  accept(await api("/rules/activate", { name: draft.name, revision: preview!.revision, confirmed: true }));
                  setDraft({ ...draft, preview: false });
                  setConfirm("");
                })
              }
            >
              {confirm === "keep" ? "Keep active" : "Activate"}
            </button>
          </>
        }
      >
        {confirm === "keep" && <p>Your changes are saved. The rule stays in preview until you confirm.</p>}
        <p>
          Scheduled runs will <strong>{actionText(draft)}</strong> for matching titles
          {grace[0] > 0 ? ` after ${durationText(draft.grace_period)} in the grace queue` : " without a grace period"}. This changes your real
          library.
        </p>
        <p className="help">The preview found {titles.length} {titles.length === 1 ? "title" : "titles"} right now.</p>
      </Modal>
      <Modal
        open={confirm === "delete"}
        onClose={() => setConfirm("")}
        title={`Delete “${saved?.name}”?`}
        footer={
          <>
            <button onClick={() => setConfirm("")}>Cancel</button>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                work(async () => {
                  await save({ rules: rules.filter((_, i) => i !== index) });
                  go("rules");
                })
              }
            >
              Delete rule
            </button>
          </>
        }
      >
        <p>The rule is removed from your configuration. This does not undo anything it already did.</p>
      </Modal>
    </>
  );
}

export function ScheduleFields({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const cron: string = value || "";
  const simple = /^(\d+) (\d+) \* \* (\*|0)$/.exec(cron);
  const scheduleMode = !cron ? "none" : simple ? (simple[3] === "*" ? "daily" : "weekly") : "custom";
  const time = simple ? `${simple[2].padStart(2, "0")}:${simple[1].padStart(2, "0")}` : "03:00";
  return (
    <>
            <Field label="Run" help="Times use the scheduler timezone from Settings.">
              <Segmented
                label="Run"
                value={scheduleMode}
                options={[
                  ["none", "No schedule"],
                  ["daily", "Daily"],
                  ["weekly", "Weekly"],
                  ["custom", "Custom"],
                ]}
                onChange={(m) =>
                  onChange(
                      m === "none" ? undefined : m === "daily" ? "0 3 * * *" : m === "weekly" ? "0 3 * * 0" : cron || "0 3 * * *",
                  )
                }
              />
            </Field>
            {simple && (
              <Field label={scheduleMode === "weekly" ? "Every Sunday at" : "At"} htmlFor="rule-time">
                <input
                  id="rule-time"
                  type="time"
                  className="short"
                  value={time}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(":");
                    if (h && m) onChange(`${Number(m)} ${Number(h)} * * ${simple[3]}`);
                  }}
                />
              </Field>
            )}
            {scheduleMode === "custom" && (
              <Field label="Cron" htmlFor="rule-cron" help="Five fields: minute, hour, day of month, month, day of week.">
                <input id="rule-cron" className="mono" value={cron} onChange={(e) => onChange(e.target.value || undefined)} />
              </Field>
            )}
    </>
  );
}

/** Next three runs per cron, from the server; a cron is missing while loading and null when invalid. */
export function useNextRuns(schedules: string[], timezone?: string, delay = 300): Record<string, string[] | null> {
  const [next, setNext] = useState<Record<string, string[] | null>>({});
  const key = JSON.stringify([schedules, timezone]);
  useEffect(() => {
    if (!schedules.length) return;
    let alive = true;
    // ponytail: fetched once per change, so times go stale on a page left open; poll if that matters.
    const t = setTimeout(
      () =>
        api("/schedule/next", { schedules, timezone })
          .then((r) => alive && setNext(r.next))
          .catch(() => {}),
      delay,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key]);
  return next;
}

export function NextRuns({ cron, timezone }: { cron: string | undefined; timezone?: string }) {
  const runs = useNextRuns(cron ? [cron] : [], timezone)[cron || ""];
  if (!cron || runs === undefined) return null;
  return (
    <p className="meta" role="status">
      {runs
        ? `Next: ${when(runs[0], timezone)} (${relative(runs[0])}) · ${runs
            .slice(1)
            .map((r) => when(r, timezone))
            .join(" · ")}`
        : "Not a valid schedule"}
    </p>
  );
}
