import { useEffect, useMemo, useState } from "react";
import { Bell, CircleCheck, Plug, Plus, Save, Search } from "lucide-react";
import { api, type Json } from "./api";
import type { Shared } from "./types";
import { NOTIFY_EVENTS, NOTIFY_SERVICES, SERVICES, channelId, relative, scheduleText, when } from "./lib";
import { listPatch } from "./Lists";
import { NextRuns, ScheduleFields, useNextRuns } from "./Rules";
import { Field, Modal, Pill, Section, Toolbar, ToolButton } from "./ui";

const secretKey = (name: string) => (name === "plex" ? "token" : "api_key");

function ConnectionForm({
  name,
  value,
  onChange,
  configured,
}: {
  name: string;
  value: Json;
  onChange: (v: Json) => void;
  configured: boolean;
}) {
  const key = secretKey(name);
  const id = (f: string) => `${name}-${f}`;
  return (
    <>
      <Field label="URL" htmlFor={id("url")}>
        <input
          id={id("url")}
          type="url"
          required
          value={value.url || ""}
          placeholder={`http://${name}:${SERVICES[name].port}`}
          onChange={(e) => onChange({ ...value, url: e.target.value })}
        />
      </Field>
      <Field label={name === "plex" ? "Plex token" : "API key"} htmlFor={id("key")} help={configured ? "Stored. Leave empty to keep it." : undefined}>
        <input
          id={id("key")}
          type="password"
          autoComplete="off"
          value={value[key] || ""}
          placeholder={configured ? "••••••••" : name === "plex" ? "X-Plex-Token" : "API key"}
          onChange={(e) => {
            const next = { ...value };
            if (e.target.value) next[key] = e.target.value;
            else delete next[key];
            onChange(next);
          }}
        />
      </Field>
      {name === "plex" && (
        <Field label="Collection name" htmlFor={id("collection")} help="Used by rules that show queued titles in Plex.">
          <input
            id={id("collection")}
            value={value.leaving_soon_collection || ""}
            placeholder="Leaving Soon"
            onChange={(e) => onChange({ ...value, leaving_soon_collection: e.target.value || undefined })}
          />
        </Field>
      )}
      {name === "seerr" && (
        <Field label="CSRF Protection" help="Turn this on when CSRF Protection is on in Seerr (Settings > Network). Without it, Seerr refuses to remove requests.">
          <label className="check">
            <input type="checkbox" checked={value.csrf === true} onChange={(e) => onChange({ ...value, csrf: e.target.checked })} />
            Send a CSRF token with changes
          </label>
        </Field>
      )}
      <Field label="Certificates">
        <label className="check">
          <input
            type="checkbox"
            checked={value.verify_ssl !== false}
            onChange={(e) => onChange({ ...value, verify_ssl: e.target.checked })}
          />
          Verify TLS certificates
        </label>
      </Field>
    </>
  );
}

function ProviderPicker({
  locale,
  setLocale,
  providers,
  setProviders,
  work,
  busy,
}: {
  locale: string;
  setLocale: (v: string) => void;
  providers: string[];
  setProviders: (v: string[]) => void;
  work: Shared["work"];
  busy: boolean;
}) {
  const [options, setOptions] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const all = [...new Set([...providers, ...options])];
    return all.filter((p) => p.toLowerCase().includes(query.toLowerCase()));
  }, [options, providers, query]);
  return (
    <>
      <Field label="Country" htmlFor="locale" help="Language and country code, for example nl_NL or en_US.">
        <div className="inline-fields">
          <input
            id="locale"
            className="short"
            value={locale}
            required
            pattern="[a-z]{2}_[A-Z]{2}"
            placeholder="nl_NL"
            onChange={(e) => {
              setLocale(e.target.value);
              setOptions([]);
            }}
          />
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() =>
              work(async () => {
                const list: Json[] = await api(`/providers?locale=${encodeURIComponent(locale)}`);
                setOptions(list.map((p) => p.clear_name));
              })
            }
          >
            Load services
          </button>
        </div>
      </Field>
      <Field label="Your services" help="“My services” in streaming conditions means these.">
        {providers.length ? (
          <p className="pills">
            {providers.map((p) => (
              <Pill key={p} tone="violet">
                {p}
              </Pill>
            ))}
          </p>
        ) : (
          <p className="hint">No services selected. Load the services for your country and tick the ones you pay for.</p>
        )}
        {(options.length > 0 || providers.length > 0) && (
          <>
            {options.length > 12 && (
              <label className="search">
                <Search size={16} aria-hidden />
                <input
                  type="search"
                  aria-label="Filter services"
                  placeholder="Filter services"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
            <div className="provider-grid">
              {shown.map((p) => (
                <label className="check" key={p}>
                  <input
                    type="checkbox"
                    checked={providers.includes(p)}
                    onChange={(e) => setProviders(e.target.checked ? [...providers, p] : providers.filter((x) => x !== p))}
                  />
                  {p}
                </label>
              ))}
            </div>
          </>
        )}
      </Field>
    </>
  );
}

function Timezone({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const zones = useMemo(() => {
    try {
      return (Intl as any).supportedValuesOf("timeZone") as string[];
    } catch {
      return [];
    }
  }, []);
  return (
    <Field label="Timezone" htmlFor="timezone" help="Schedules follow this timezone, including daylight saving time.">
      <input id="timezone" list="timezones" required value={value} placeholder="Europe/Amsterdam" onChange={(e) => onChange(e.target.value)} />
      <datalist id="timezones">
        {zones.map((z) => (
          <option key={z} value={z} />
        ))}
      </datalist>
    </Field>
  );
}

/** First run: one form, saved at once, so the configuration is valid from the start. */
export function Setup({ doc, busy, work, save }: Shared) {
  const [values, setValues] = useState<Json>({});
  const [tested, setTested] = useState<string[]>([]);
  const [locale, setLocale] = useState("en_US");
  const [providers, setProviders] = useState<string[]>([]);
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  return (
    <div className="content setup">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          work(async () => {
            await save({ integrations: values, profile: { locale, providers }, scheduler: { timezone }, rules: [] });
          });
        }}
      >
        <h1>Connect your library</h1>
        <p className="lead">Excludarr needs Radarr, Sonarr or both. The other services unlock extra conditions and can be added later.</p>
        {[
          ["Radarr and Sonarr", ["radarr", "sonarr"]],
          ["Optional", ["plex", "tautulli", "seerr"]],
        ].map(([group, names]) => (
          <div key={group as string}>
            <h2 className="setup-group">{group}</h2>
            {(names as string[]).map((name) => (
              <div className={"setup-card" + (values[name] ? " on" : "")} key={name}>
                <label className="setup-card-head">
                  <input
                    type="checkbox"
                    checked={!!values[name]}
                    onChange={(e) => setValues({ ...values, [name]: e.target.checked ? { url: "" } : undefined })}
                  />
                  <strong>{SERVICES[name].label}</strong>
                  <span className="meta">{SERVICES[name].purpose}</span>
                </label>
                {values[name] && (
                  <>
                    <ConnectionForm
                      name={name}
                      value={values[name]}
                      configured={!!doc.secrets[`integrations.${name}.${secretKey(name)}`]?.configured}
                      onChange={(v) => {
                        setValues({ ...values, [name]: v });
                        setTested(tested.filter((t) => t !== name));
                      }}
                    />
                    <Field label="">
                      <div className="inline-fields">
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy || !values[name].url}
                          onClick={() =>
                            work(async () => {
                              await api(`/integrations/${name}/test`, values[name]);
                              setTested([...tested, name]);
                            })
                          }
                        >
                          <Plug size={16} aria-hidden /> Test
                        </button>
                        {tested.includes(name) && (
                          <span className="ok" role="status">
                            <CircleCheck size={16} aria-hidden /> Connected
                          </span>
                        )}
                      </div>
                    </Field>
                  </>
                )}
              </div>
            ))}
          </div>
        ))}
        <div className="setup-gap" />
        <Section title="Streaming services">
          <ProviderPicker locale={locale} setLocale={setLocale} providers={providers} setProviders={setProviders} work={work} busy={busy} />
        </Section>
        <Section title="Schedule">
          <Timezone value={timezone} onChange={setTimezone} />
        </Section>
        <div className="form-foot">
          <button className="primary" disabled={busy}>
            {busy ? "Saving…" : "Finish setup"}
          </button>
          <span className="hint">Saving never runs a rule.</span>
        </div>
      </form>
    </div>
  );
}

export function Settings(props: Shared & { section: string; error: string }) {
  const { doc, busy, work, save, section, error } = props;
  const integrations: Json = doc.data.integrations || {};
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Json>({});
  const [tested, setTested] = useState("");
  const [locale, setLocale] = useState(doc.data.profile?.locale || "en_US");
  const [providers, setProviders] = useState<string[]>(doc.data.profile?.providers || []);
  const configured = (name: string) => !!doc.secrets[`integrations.${name}.${secretKey(name)}`]?.configured;
  function open(name: string) {
    setEditing(name);
    setDraft(structuredClone(integrations[name] || { url: "" }));
    setTested("");
  }
  if (section === "notifications") return <Notifications {...props} />;
  if (section === "schedule") return <Schedule {...props} />;
  if (section === "general")
    return (
      <div className="content">
        <PasswordForm busy={busy} work={work} />
      </div>
    );
  if (section === "connections" || !section)
    return (
      <>
        <div className="content">
          <p className="stats">Radarr or Sonarr is required. The other services add conditions and clean-up steps.</p>
          <div className="service-grid">
            {Object.entries(SERVICES).map(([name, s]) => (
              <button key={name} className="service" onClick={() => open(name)}>
                <span className="service-head">
                  <strong>{s.label}</strong>
                  {integrations[name] ? <Pill tone="green">Configured</Pill> : <Pill>Not set up</Pill>}
                </span>
                <span className="meta">{s.purpose}</span>
                <span className="url">{integrations[name]?.url || "Select to connect"}</span>
              </button>
            ))}
          </div>
        </div>
        <Modal
          open={!!editing}
          onClose={() => setEditing(null)}
          title={editing ? `${SERVICES[editing].label} connection` : ""}
          footer={
            editing && (
              <>
                {integrations[editing] && (
                  <button
                    className="danger-outline push-left"
                    disabled={busy}
                    onClick={() =>
                      work(async () => {
                        await save({ integrations: { [editing]: null } });
                        setEditing(null);
                      })
                    }
                  >
                    Remove
                  </button>
                )}
                {tested && (
                  <span className="ok" role="status">
                    <CircleCheck size={16} aria-hidden /> {tested}
                  </span>
                )}
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    work(async () => {
                      setTested("");
                      await api(`/integrations/${editing}/test`, draft);
                      setTested("Connected");
                    })
                  }
                >
                  <Plug size={16} aria-hidden /> Test
                </button>
                <button type="submit" form="connection-form" className="primary" disabled={busy}>
                  Save
                </button>
              </>
            )
          }
        >
          {error && (
            <p className="banner red" role="alert">
              {error}
            </p>
          )}
          {editing && (
            <form
              id="connection-form"
              onSubmit={(e) => {
                e.preventDefault();
                work(async () => {
                  await save({ integrations: { [editing]: draft } });
                  setEditing(null);
                });
              }}
            >
              <ConnectionForm name={editing} value={draft} configured={configured(editing)} onChange={(v) => { setDraft(v); setTested(""); }} />
            </form>
          )}
        </Modal>
      </>
    );
  return (
    <>
      <Toolbar>
        <ToolButton icon={Save} label="Save" type="submit" form="settings-form" disabled={busy} />
      </Toolbar>
      <div className="content">
        <form
          id="settings-form"
          className="narrow"
          onSubmit={(e) => {
            e.preventDefault();
            work(async () => {
              await save({ profile: { ...doc.data.profile, locale, providers } });
            });
          }}
        >
          <Section title="Streaming services">
            <ProviderPicker locale={locale} setLocale={setLocale} providers={providers} setProviders={setProviders} work={work} busy={busy} />
          </Section>
        </form>
      </div>
    </>
  );
}

type ScheduleRow = { kind: "Rule" | "List"; name: string; schedule?: string; paused: boolean; index: number };

function Schedule({ doc, busy, work, save, error }: Shared & { error: string }) {
  const rules: Json[] = doc.data.rules || [];
  const lists: Json = doc.data.list_proxy?.lists || {};
  const saved: string = doc.data.scheduler?.timezone || "UTC";
  const [timezone, setTimezone] = useState(saved);
  const [stopped, setStopped] = useState(false);
  const [editing, setEditing] = useState<ScheduleRow | null>(null);
  const [draft, setDraft] = useState<string | undefined>();
  useEffect(() => {
    let alive = true;
    api("/runtime")
      .then((r) => alive && setStopped(r.running === false))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const rows: ScheduleRow[] = [
    ...rules.map((r, index) => ({ kind: "Rule" as const, name: r.name, schedule: r.schedule, paused: r.enabled === false, index })),
    ...Object.entries(lists).map(([name, l], index) => ({ kind: "List" as const, name, schedule: l.schedule, paused: false, index })),
  ];
  const next = useNextRuns([...new Set(rows.flatMap((r) => (r.schedule ? [r.schedule] : [])))], saved, 0);
  // The server only accepts a changed active rule in preview mode, like the rule editor.
  const reverts = editing?.kind === "Rule" && rules[editing.index]?.preview === false && draft !== editing.schedule;
  return (
    <>
      <Toolbar>
        <ToolButton icon={Save} label="Save" type="submit" form="settings-form" disabled={busy} />
      </Toolbar>
      <div className="content">
        {stopped && (
          <p className="banner amber" role="status">
            The scheduler is not running, so nothing below runs until it starts.
          </p>
        )}
        <form
          id="settings-form"
          className="narrow"
          onSubmit={(e) => {
            e.preventDefault();
            work(async () => {
              await save({ scheduler: { timezone } });
            });
          }}
        >
          <Section title="Schedule">
            <Timezone value={timezone} onChange={setTimezone} />
          </Section>
        </form>
        <Section title="Scheduled runs">
          {rows.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Kind</th>
                    <th>Schedule</th>
                    <th>Next run</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const runs = row.schedule ? next[row.schedule] : undefined;
                    return (
                      <tr key={`${row.kind}:${row.name}`}>
                        <td>
                          {row.name} {row.paused && <Pill tone="amber">Paused</Pill>}
                        </td>
                        <td>{row.kind}</td>
                        <td>{row.schedule ? scheduleText(row.schedule) : "No schedule"}</td>
                        <td>
                          {!row.schedule
                            ? "—"
                            : runs === null
                              ? "Not a valid schedule"
                              : runs && `${when(runs[0], saved)} (${relative(runs[0])})`}
                        </td>
                        <td className="row-actions">
                          <button
                            className="secondary"
                            disabled={busy}
                            aria-label={`Edit schedule of ${row.name}`}
                            onClick={() => {
                              setEditing(row);
                              setDraft(row.schedule);
                            }}
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="hint">No rules or lists yet.</p>
          )}
        </Section>
      </div>
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? `Schedule of ${editing.name}` : ""}
        footer={
          <button type="submit" form="schedule-form" className="primary" disabled={busy}>
            Save
          </button>
        }
      >
        {error && (
          <p className="banner red" role="alert">
            {error}
          </p>
        )}
        {editing && (
          <form
            id="schedule-form"
            onSubmit={(e) => {
              e.preventDefault();
              work(async () => {
                if (editing.kind === "List") await save(listPatch(editing.name, { ...lists[editing.name], schedule: draft }));
                else {
                  const list = [...rules];
                  list[editing.index] = { ...list[editing.index], schedule: draft, ...(reverts ? { preview: true } : {}) };
                  if (!draft) delete list[editing.index].schedule;
                  await save({ rules: list });
                }
                setEditing(null);
              });
            }}
          >
            <ScheduleFields value={draft} onChange={setDraft} />
            <NextRuns cron={draft} timezone={saved} />
            {editing.paused && <p className="help">This rule is paused, so scheduled runs skip it.</p>}
            {reverts && (
              <p className="banner amber" role="status">
                This rule is active. Saving a changed schedule returns it to preview only; preview and activate it again from the rule.
              </p>
            )}
          </form>
        )}
      </Modal>
    </>
  );
}

function PasswordForm({ busy, work }: Pick<Shared, "busy" | "work">) {
  const [current, setCurrent] = useState(""),
    [next, setNext] = useState(""),
    [confirm, setConfirm] = useState(""),
    [done, setDone] = useState(false);
  const mismatch = !!confirm && confirm !== next;
  return (
    <form
      className="narrow"
      onSubmit={(e) => {
        e.preventDefault();
        setDone(false);
        work(async () => {
          await api("/auth/password", { current, new: next });
          setCurrent("");
          setNext("");
          setConfirm("");
          setDone(true);
        });
      }}
    >
      <Section title="Password">
        <Field label="Current password" htmlFor="pw-current">
          <input id="pw-current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="New password" htmlFor="pw-new" help="At least 12 characters. Other signed-in browsers are signed out.">
          <input id="pw-new" type="password" autoComplete="new-password" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <Field label="Confirm new password" htmlFor="pw-confirm" help={mismatch ? "Passwords do not match." : undefined}>
          <input
            id="pw-confirm"
            type="password"
            autoComplete="new-password"
            required
            aria-invalid={mismatch}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        <div className="form-foot">
          <button className="secondary" disabled={busy || mismatch || !confirm}>
            Change password
          </button>
          {done && (
            <span className="ok" role="status">
              <CircleCheck size={16} aria-hidden /> Password changed
            </span>
          )}
        </div>
      </Section>
    </form>
  );
}

const NEW_CHANNEL: Json = {
  service: "discord",
  enabled: true,
  events: NOTIFY_EVENTS.map(([e]) => e).filter((e) => e !== "left_queue"),
};

function Notifications({ doc, busy, work, save, error }: Shared & { error: string }) {
  const channels: Json = doc.data.notifications || {};
  const [editing, setEditing] = useState<string | null>(null); // channel id, or "" for a new one
  const [draft, setDraft] = useState<Json>({});
  const [sent, setSent] = useState(false);
  const stored = !!editing && !!doc.secrets[`notifications.${editing}.apprise_url`]?.configured;
  const service = NOTIFY_SERVICES[draft.service] || NOTIFY_SERVICES.other;
  const events: string[] = draft.events || [];
  function open(id: string) {
    setEditing(id);
    setDraft(structuredClone(id ? channels[id] : NEW_CHANNEL));
    setSent(false);
  }
  const change = (next: Json) => {
    setDraft(next);
    setSent(false);
  };
  return (
    <>
      <Toolbar>
        <ToolButton icon={Plus} label="Add channel" onClick={() => open("")} disabled={busy} />
      </Toolbar>
      <div className="content">
        <p className="stats">Excludarr sends one summary per event per run through Apprise.</p>
        <div className="service-grid">
          {Object.entries(channels).map(([id, ch]) => (
            <button key={id} className="service" onClick={() => open(id)}>
              <span className="service-head">
                <strong>{ch.name || id}</strong>
                {ch.enabled === false ? <Pill>Disabled</Pill> : <Pill tone="green">Enabled</Pill>}
              </span>
              <span className="meta">{(NOTIFY_SERVICES[ch.service] || NOTIFY_SERVICES.other).label}</span>
              <span className="url">
                {(ch.events || []).length} {(ch.events || []).length === 1 ? "event" : "events"}
              </span>
            </button>
          ))}
          {!Object.keys(channels).length && <p className="hint">No channels yet. Add one to get notified.</p>}
        </div>
      </div>
      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? `${channels[editing]?.name || editing} channel` : "New channel"}
        footer={
          editing !== null && (
            <>
              {editing && (
                <button
                  className="danger-outline push-left"
                  disabled={busy}
                  onClick={() =>
                    work(async () => {
                      await save({ notifications: { [editing]: null } });
                      setEditing(null);
                    })
                  }
                >
                  Remove
                </button>
              )}
              {sent && (
                <span className="ok" role="status">
                  <CircleCheck size={16} aria-hidden /> Sent
                </span>
              )}
              <button
                className="secondary"
                disabled={busy || (!stored && !draft.apprise_url)}
                onClick={() =>
                  work(async () => {
                    setSent(false);
                    await api("/notifications/test", { id: editing, ...draft });
                    setSent(true);
                  })
                }
              >
                <Bell size={16} aria-hidden /> Test
              </button>
              <button type="submit" form="notification-form" className="primary" disabled={busy}>
                Save
              </button>
            </>
          )
        }
      >
        {error && (
          <p className="banner red" role="alert">
            {error}
          </p>
        )}
        {editing !== null && (
          <form
            id="notification-form"
            onSubmit={(e) => {
              e.preventDefault();
              const id = editing || channelId(draft.name || "", Object.keys(channels));
              work(async () => {
                await save({ notifications: { [id]: draft } });
                setEditing(null);
              });
            }}
          >
            <Field label="Name" htmlFor="notify-name">
              <input
                id="notify-name"
                value={draft.name || ""}
                placeholder="My phone"
                onChange={(e) => change({ ...draft, name: e.target.value || undefined })}
              />
            </Field>
            <Field label="Service" htmlFor="notify-service">
              <select id="notify-service" value={draft.service || "other"} onChange={(e) => change({ ...draft, service: e.target.value })}>
                {Object.entries(NOTIFY_SERVICES).map(([key, s]) => (
                  <option key={key} value={key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Apprise URL"
              htmlFor="notify-url"
              help={
                <>
                  {stored ? "Stored. Leave empty to keep it. " : `For example ${service.example}. `}
                  <a href={service.docs} target="_blank" rel="noreferrer">
                    How to get this
                  </a>
                </>
              }
            >
              <input
                id="notify-url"
                type="password"
                autoComplete="off"
                required={!stored}
                value={draft.apprise_url || ""}
                placeholder={stored ? "••••••••" : service.example}
                onChange={(e) => {
                  const next = { ...draft };
                  if (e.target.value) next.apprise_url = e.target.value;
                  else delete next.apprise_url;
                  change(next);
                }}
              />
            </Field>
            <Field label="Status">
              <label className="check">
                <input type="checkbox" checked={draft.enabled !== false} onChange={(e) => change({ ...draft, enabled: e.target.checked })} />
                Enabled
              </label>
            </Field>
            <Field label="Notify me about">
              {NOTIFY_EVENTS.map(([key, label]) => (
                <label className="check" key={key}>
                  <input
                    type="checkbox"
                    checked={events.includes(key)}
                    onChange={(e) =>
                      change({ ...draft, events: e.target.checked ? [...events, key] : events.filter((x) => x !== key) })
                    }
                  />
                  {label}
                </label>
              ))}
            </Field>
          </form>
        )}
      </Modal>
    </>
  );
}
