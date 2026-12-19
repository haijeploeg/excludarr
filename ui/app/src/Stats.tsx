import { useEffect, useState } from "react";
import { ChartColumn, RefreshCw } from "lucide-react";
import { api, type Json } from "./api";
import type { Shared } from "./types";
import { ACTIONS, bytes } from "./lib";
import { Empty, Section, Toolbar, ToolButton } from "./ui";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "2026-03" as a month name; the server already placed entries in the scheduler timezone. */
const monthName = (month: string, format: "short" | "long") => {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1)).toLocaleString("en", {
    month: format,
    year: format === "long" ? "numeric" : undefined,
    timeZone: "UTC",
  });
};

export function Stats({ work, busy }: Shared) {
  const [data, setData] = useState<Json | null>(null);
  const load = () =>
    work(async () => {
      setData(await api("/stats"));
    });
  useEffect(() => {
    load();
  }, []);

  const months: Json[] = data?.months || [];
  const peak = Math.max(0, ...months.map((m) => m.freed_bytes));
  const actions: Json[] = data?.actions || [];
  const providers: Json[] = data?.providers || [];
  const rules: Json[] = data?.rules || [];
  const total = data?.total || {};
  const unattributed = data?.unattributed || {};

  return (
    <>
      <Toolbar>
        <ToolButton icon={RefreshCw} label="Refresh" spin={busy} disabled={busy} onClick={load} />
      </Toolbar>
      <div className="content">
        {!data ? (
          <p className="hint" role="status">
            Loading…
          </p>
        ) : !total.actions ? (
          <Empty icon={ChartColumn} title="No stats yet">
            <p>Figures appear here once an active rule has acted on your library.</p>
          </Empty>
        ) : (
          <>
            <section className="lead">
              <h1 className="figure">
                <span className="figure-value">{bytes(total.freed_bytes)}</span> freed in total
              </h1>
              <p className="stats">
                <strong>{plural(total.actions, "action")}</strong> performed by your rules. Failed actions are not counted.
              </p>
            </section>

            <Section title="Freed per month">
              {/* The bars are a picture of the table below them, which is what assistive technology reads. */}
              <ol className="month-chart" aria-hidden>
                {months.map((m) => (
                  <li
                    key={m.month}
                    title={`${monthName(m.month, "long")}: ${bytes(m.freed_bytes)}, ${plural(m.actions, "action")}`}
                  >
                    <span className="month-bar">
                      <span style={{ height: `${peak ? (100 * m.freed_bytes) / peak : 0}%` }} />
                    </span>
                    <span className="month-label">{monthName(m.month, "short")}</span>
                  </li>
                ))}
              </ol>
              <table className="sr-only">
                <caption>Freed per month</caption>
                <thead>
                  <tr>
                    <th scope="col">Month</th>
                    <th scope="col">Freed</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => (
                    <tr key={m.month}>
                      <th scope="row">{monthName(m.month, "long")}</th>
                      <td>{bytes(m.freed_bytes)}</td>
                      <td>{m.actions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>

            <Section title="By action">
              <ul className="action-cards">
                {actions.map((row) => (
                  <li key={row.action} className={`action-card ${ACTIONS[row.action]?.tone || "grey"}`}>
                    <span className="action-name">{ACTIONS[row.action]?.label || row.action}</span>
                    <strong className="action-count">{plural(row.count, "time")}</strong>
                    <span className="action-freed">
                      {row.freed_bytes ? `${bytes(row.freed_bytes)} freed` : "No space freed"}
                    </span>
                    <span className="action-share" aria-hidden>
                      <span style={{ width: `${(100 * row.count) / total.actions}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            </Section>

            <Section title="By streaming service">
              {providers.length > 0 && (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Service</th>
                        <th scope="col" className="num">
                          Titles
                        </th>
                        <th scope="col" className="num">
                          Freed
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {providers.map((row) => (
                        <tr key={row.provider}>
                          <td>{row.provider}</td>
                          <td className="num">{row.titles}</td>
                          <td className="num">{bytes(row.freed_bytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="hint">
                {providers.length > 0 && "A title on several services counts for each of them. "}
                {unattributed.titles > 0
                  ? `${plural(unattributed.titles, "title")} (${bytes(unattributed.freed_bytes)}) had no streaming match recorded and ${unattributed.titles === 1 ? "is" : "are"} not attributed to a service.`
                  : ""}
              </p>
            </Section>

            <Section title="Top rules">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Rule</th>
                      <th scope="col" className="num">
                        Actions
                      </th>
                      <th scope="col" className="num">
                        Freed
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rules.map((row) => (
                      <tr key={row.rule}>
                        <td>{row.rule}</td>
                        <td className="num">{row.count}</td>
                        <td className="num">{bytes(row.freed_bytes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          </>
        )}
      </div>
    </>
  );
}
