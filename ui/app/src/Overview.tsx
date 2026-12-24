import { useEffect, useState } from "react";
import { CircleDashed, LayoutDashboard, RefreshCw } from "lucide-react";
import { api, type Json } from "./api";
import type { Shared } from "./types";
import { ACTIONS, bytes, relative, when } from "./lib";
import { Empty, Mark, Pill, Section, Toolbar, ToolButton } from "./ui";
import { acts, groupTitles, poster } from "./Library";
import { loadPreview, usePreview } from "./preview";

const FREES_SPACE = new Set(["delete", "delete_files"]);

/** One row per action: each title counted once, under the rule that acts on it. */
export function actionBreakdown(document: Json | null, rules: Json[]) {
  const rows = new Map<string, { titles: number; bytes: number }>();
  for (const title of groupTitles(document)) {
    const acting = title.lead;
    if (!acts(acting)) continue;
    const action = rules.find((r) => r.name === acting.rule)?.action || "";
    const row = rows.get(action) || { titles: 0, bytes: 0 };
    row.titles++;
    row.bytes += title.size;
    rows.set(action, row);
  }
  return [...rows.entries()].sort((a, b) => b[1].titles - a[1].titles);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function Overview({ doc, work, busy, go }: Shared) {
  const rules: Json[] = doc.data.rules || [];
  const data = usePreview(doc.revision);
  const [queue, setQueue] = useState<Json[] | null>(null);
  const [activity, setActivity] = useState<Json[] | null>(null);
  const [disk, setDisk] = useState<Json | null>(null);
  const load = (force: boolean) =>
    work(async () => {
      const [waiting, recent] = await Promise.all([api("/records/Grace queue"), api("/records/Activity")]);
      setQueue(waiting.items || []);
      setActivity(recent.items || []);
      if (rules.length) await loadPreview(doc.revision, force);
    });
  useEffect(() => {
    load(false);
    // Decorative context for the figure: never blocks or fails the page.
    api("/storage").then(setDisk, () => {});
  }, [doc.revision]);

  const summary = data?.summary || {};
  const rows = actionBreakdown(data, rules);
  // Same count as the Library page: titles a rule could not decide on.
  const unknown = (data?.rules || []).reduce((n: number, r: Json) => n + (r.diagnostics?.unknown_count || 0), 0);
  const previewOnly = rules.filter((r) => r.preview !== false).length;
  const now = summary.estimated_now_bytes || 0;
  const later = summary.estimated_after_grace_bytes || 0;
  const queued = summary.estimated_in_queue_bytes || 0;
  const total = disk?.total_bytes || 0;
  const used = total - (disk?.free_bytes || 0);
  // What the rules free comes out of the used part.
  const freed = Math.min(used, now + later);
  const titleTotal = rows.reduce((n, [, row]) => n + row.titles, 0) || 1;
  // Grace-queue records carry no artwork; the preview knows the same items by key.
  const posters = new Map<string, string>();
  for (const r of data?.rules || []) for (const m of r.matches || []) if (m.poster) posters.set(m.key, m.poster);
  // Artwork of the largest matched titles; purely decorative, so it never blocks the figures.
  const art = groupTitles(data)
    .filter((t) => t.lead.next_step !== "protected")
    .map((t) => ({ size: t.size, url: t.items.flat().find((m) => m.poster)?.poster as string | undefined }))
    .filter((t) => t.url)
    .sort((a, b) => b.size - a.size)
    .slice(0, 6);

  return (
    <>
      <Toolbar>
        <ToolButton
          icon={RefreshCw}
          label={busy ? "Checking…" : "Refresh"}
          spin={busy}
          disabled={busy || !rules.length}
          onClick={() => load(true)}
        />
      </Toolbar>
      <div className="content">
        {!rules.length ? (
          <Empty icon={LayoutDashboard} title="Start with a rule">
            <p>Rules decide what leaves your library. Nothing changes until you activate one.</p>
            <button className="primary" onClick={() => go("rules/new")}>
              Create your first rule
            </button>
          </Empty>
        ) : (
          <section className="lead" aria-busy={!data}>
            {art.length > 0 && (
              <div className="lead-art" aria-hidden>
                {art.map((t) => (
                  <img key={t.url} src={poster(t.url, "w342")} alt="" loading="lazy" />
                ))}
              </div>
            )}
            {data ? (
              <>
                <h1 className="figure">
                  <span className="figure-value">{bytes(now + later)}</span> reclaimable
                </h1>
                <p className="stats" role="status">
                  {bytes(now)} ready now · {bytes(queued)} in the grace queue · {bytes(later - queued)} not queued yet
                </p>
                <p className="stats">
                  <strong>{plural(summary.unique_titles || 0, "title")}</strong> matched by {plural(rules.length, "rule")}
                  {unknown > 0 && (
                    <>
                      {" "}
                      · <CircleDashed size={14} className="mark unknown" aria-hidden /> {unknown} unknown, never acted on
                    </>
                  )}
                </p>
                {total > 0 && (
                  <div className="storage">
                    <div className="storage-bar" aria-hidden>
                      <span style={{ width: `${(100 * (used - freed)) / total}%` }} />
                      <span className="freed" style={{ width: `${(100 * freed) / total}%` }} />
                    </div>
                    <p>
                      <span>{bytes(used)} used</span>
                      {freed > 0 && <span className="freed">{bytes(freed)} your rules free</span>}
                      <span>
                        {bytes(total - used)} free of {bytes(total)}
                      </span>
                    </p>
                  </div>
                )}
              </>
            ) : (
              <>
                <h1 className="figure">{busy ? "Checking your library…" : "No results loaded"}</h1>
                <p className="stats" role="status">
                  {busy ? "Every rule is evaluated in preview. Nothing is changed." : "Refresh to evaluate your rules again."}
                </p>
              </>
            )}
            {previewOnly > 0 && (
              <p className="banner amber">
                {previewOnly === rules.length
                  ? "Every rule is preview only: matches are reported, but your library never changes."
                  : `${previewOnly} of ${plural(rules.length, "rule")} ${previewOnly === 1 ? "is" : "are"} preview only and never ${previewOnly === 1 ? "changes" : "change"} your library.`}{" "}
                <a href="#/rules">Activate a rule</a> when its matches look right.
              </p>
            )}
            <div className="lead-actions">
              <button className="primary" onClick={() => go("library")}>
                Review titles
              </button>
              <button onClick={() => go("rules")}>Edit rules</button>
            </div>
          </section>
        )}

        {data && rows.length > 0 && (
          <Section title="What your rules will do">
            <ul className="action-cards">
              {rows.map(([action, row]) => (
                <li key={action} className={`action-card ${ACTIONS[action]?.tone || "grey"}`}>
                  <span className="action-name">{ACTIONS[action]?.label || action || "Unknown action"}</span>
                  <strong className="action-count">{plural(row.titles, "title")}</strong>
                  <span className="action-freed">
                    {FREES_SPACE.has(action) ? `${bytes(row.bytes)} freed` : "No space freed"}
                  </span>
                  <span className="action-share" aria-hidden>
                    <span style={{ width: `${(100 * row.titles) / titleTotal}%` }} />
                  </span>
                  <small>{ACTIONS[action]?.help}</small>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="Leaving next" aside={<a href="#/queue">Grace queue</a>}>
          {!queue ? (
            <p className="hint">Loading…</p>
          ) : !queue.length ? (
            <p className="hint">Nothing is waiting in the grace queue.</p>
          ) : (
            <ul className="poster-row">
              {queue.slice(0, 12).map((r) => (
                <li key={`${r.rule}:${r.item_key}`}>
                  <a className="media-card" href="#/queue">
                    <span className="poster">
                      {posters.get(r.item_key) ? (
                        <img src={poster(posters.get(r.item_key))} alt="" loading="lazy" />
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
                        {bytes(r.size_bytes)} · {r.rule}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {queue && queue.length > 12 && <p className="hint">And {queue.length - 12} more.</p>}
        </Section>
          <Section title="Recent activity" aside={<a href="#/activity">All activity</a>}>
            {!activity ? (
              <p className="hint">Loading…</p>
            ) : !activity.length ? (
              <p className="hint">No rule has acted yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <tbody>
                    {activity.slice(0, 5).map((r, i) => (
                      <tr key={i}>
                        <td>
                          <span className="result">
                            <Mark result={!!r.ok} /> {r.title}
                          </span>
                          <small className="block">
                            {ACTIONS[r.action]?.label || r.action} · {r.rule}
                          </small>
                        </td>
                        <td className="nowrap" title={when(r.at)}>
                          {relative(r.at)}
                        </td>
                        <td className="num">{r.size_freed ? bytes(r.size_freed) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
      </div>
    </>
  );
}
