import { useEffect, useState } from "react";
import { ArrowLeft, Copy, DatabaseZap, Eye, EyeOff, KeyRound, ListChecks, Plus, RefreshCw, Rss } from "lucide-react";
import { api, type Json } from "./api";
import type { Shared } from "./types";
import { WhenBuilder } from "./conditions";
import { Evidence } from "./Library";
import { when as at } from "./lib";
import { NextRuns, ScheduleFields } from "./Rules";
import { Empty, Field, Modal, Pill, Section, Segmented, Toolbar, ToolButton } from "./ui";

const SOURCE_TYPES: Record<string, string> = {
  tmdb: "TMDB",
  trakt: "Trakt",
  plex_watchlist: "Plex watchlist",
  stevenlu: "StevenLu popular movies",
};

function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The patch that saves one list. Patches merge, so a removed schedule must be an explicit null. */
export const listPatch = (name: string, list: Json, credentials: Json = {}) => ({
  list_proxy: { ...credentials, lists: { [name]: { ...list, schedule: list.schedule ?? null } }, sources: {} },
});

export function Lists({ doc, save, work, busy, error }: Shared & { error: string }) {
  const proxy = doc.data.list_proxy || {},
    sources: Json = proxy.sources || {},
    lists: Json = proxy.lists || {};
  const [key, setKey] = useState(""),
    [tmdb, setTmdb] = useState(""),
    [sourceName, setSourceName] = useState<string | null>(null),
    [originalSource, setOriginalSource] = useState(""),
    [source, setSource] = useState<Json>({}),
    [listName, setListName] = useState<string | null>(null),
    [list, setList] = useState<Json>({}),
    [copied, setCopied] = useState(""),
    [contents, setContents] = useState<{ name: string; data: Json } | null>(null),
    [stored, setStored] = useState<{ api_key: string; source: string } | null>(null),
    [shown, setShown] = useState(false);
  const keyStatus = doc.secrets["list_proxy.api_key"];
  /** The feed key is the one revealable secret; load it masked so the field shows it is set. */
  async function storedKey() {
    if (stored) return stored.api_key;
    const value = await api("/feed-key");
    setStored(value);
    return value.api_key as string;
  }
  useEffect(() => {
    if (keyStatus?.configured && !stored) work(async () => setKey(await storedKey()));
  }, [keyStatus?.configured]);
  const keyChanged = !!key && key !== stored?.api_key;
  const showContents = (name: string) =>
    work(async () => setContents({ name, data: await api(`/lists/${encodeURIComponent(name)}`) }));
  function credentials() {
    return {
      ...(keyChanged ? { api_key: key } : {}),
      ...(tmdb ? { tmdb_token: tmdb } : {}),
    };
  }
  const sourceField = (k: string, v: unknown) => setSource({ ...source, [k]: v });
  const feed = async (name: string) =>
    `${window.location.origin}/lists/${name}?apikey=${encodeURIComponent(keyChanged ? key : await storedKey())}`;

  if (listName !== null)
    return (
      <>
        <Toolbar>
          <ToolButton icon={ArrowLeft} label="Lists" onClick={() => setListName(null)} />
        </Toolbar>
        <div className="content">
          <form
            className="narrow"
            onSubmit={(e) => {
              e.preventDefault();
              work(async () => {
                // Setup makes the feed key; a configuration from before that gets one with its first list.
                const first = keyStatus?.configured || key ? {} : { api_key: newKey() };
                await save(listPatch(listName, list, { ...credentials(), ...first }));
                setListName(null);
              });
            }}
          >
            <Section title={lists[listName] ? `Edit ${listName}` : "New list"}>
              <Field label="Name" htmlFor="list-name" help="Lowercase letters, digits, dashes. Becomes part of the feed URL.">
                <input
                  id="list-name"
                  value={listName}
                  onChange={(e) => setListName(e.target.value)}
                  required
                  pattern="[a-z0-9][a-z0-9_\-]*"
                  placeholder="movies"
                />
              </Field>
              <Field label="For">
                <Segmented
                  label="Target"
                  value={list.target}
                  options={[
                    ["radarr", "Radarr"],
                    ["sonarr", "Sonarr"],
                  ]}
                  onChange={(target) => setList({ ...list, target })}
                />
              </Field>
              <Field label="Sources">
                {Object.keys(sources).length ? (
                  Object.keys(sources).map((name) => (
                    <label className="check" key={name}>
                      <input
                        type="checkbox"
                        checked={(list.sources || []).includes(name)}
                        onChange={(e) =>
                          setList({
                            ...list,
                            sources: e.target.checked ? [...(list.sources || []), name] : list.sources.filter((s: string) => s !== name),
                          })
                        }
                      />
                      {name}
                    </label>
                  ))
                ) : (
                  <p className="hint">Add a source first.</p>
                )}
              </Field>
            </Section>
            <Section title="Leave out">
              <p className="hint">Titles that match are left out of the feed; all others stay in it.</p>
              <WhenBuilder
                value={list.when}
                noun="title"
                ctx={{ target: list.target, integrations: doc.data.integrations || {} }}
                onChange={(when) => setList({ ...list, when })}
              />
              <Field label="When unknown">
                <Segmented
                  label="When availability is unknown"
                  value={list.on_unknown || "include"}
                  options={[
                    ["include", "Keep the title"],
                    ["exclude", "Leave it out"],
                  ]}
                  onChange={(on_unknown) => setList({ ...list, on_unknown })}
                />
              </Field>
            </Section>
            <Section title="Refresh">
              <ScheduleFields value={list.schedule} onChange={(schedule) => setList({ ...list, schedule })} />
              <NextRuns cron={list.schedule} timezone={doc.data.scheduler?.timezone} />
            </Section>
            <div className="form-foot">
              <button className="primary" disabled={busy}>
                Save list
              </button>
            </div>
          </form>
        </div>
      </>
    );

  return (
    <>
      <Toolbar>
        <ToolButton
          icon={Plus}
          label="New list"
          onClick={() => {
            setListName("");
            setList({ target: "radarr", sources: [], when: { streaming: "my_providers" }, on_unknown: "include" });
          }}
        />
        <ToolButton
          icon={DatabaseZap}
          label="New source"
          onClick={() => {
            setSourceName("");
            setOriginalSource("");
            setSource({ type: "tmdb", mode: "popular", media_type: "movie", limit: 100 });
          }}
        />
      </Toolbar>
      <div className="content">
        <p className="stats">
          Lists filter popular, trending or saved lists before Radarr or Sonarr imports them. Add the feed URL as a custom list in Radarr or
          Sonarr.
        </p>
        <Section title="Lists">
          {Object.keys(lists).length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>For</th>
                    <th>Sources</th>
                    <th>Unknown</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(lists).map(([name, l]) => (
                    <tr key={name}>
                      <td>
                        <button
                          className="link"
                          onClick={() => {
                            setListName(name);
                            setList(structuredClone(l));
                          }}
                        >
                          {name}
                        </button>
                      </td>
                      <td>{l.target === "sonarr" ? "Sonarr" : "Radarr"}</td>
                      <td>{(l.sources || []).join(", ")}</td>
                      <td>{(l.on_unknown || "include") === "include" ? "Kept" : "Left out"}</td>
                      <td className="row-actions">
                        <button
                          className="secondary"
                          disabled={busy || !keyStatus?.configured}
                          onClick={() =>
                            work(async () => {
                              await navigator.clipboard.writeText(await feed(name));
                              setCopied(name);
                            })
                          }
                        >
                          <Copy size={15} aria-hidden /> {copied === name ? "Copied" : "Feed URL"}
                        </button>
                        <button className="secondary" disabled={busy} onClick={() => showContents(name)}>
                          <ListChecks size={15} aria-hidden /> Contents
                        </button>
                        <button
                          className="secondary"
                          disabled={busy}
                          onClick={() =>
                            work(async () => {
                              await api("/lists/refresh", { name });
                              setContents({ name, data: await api(`/lists/${encodeURIComponent(name)}`) });
                            })
                          }
                        >
                          <RefreshCw size={15} aria-hidden /> Refresh
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={Rss} title="No lists yet">
              <p>Create a source, then a list that leaves out titles you can already stream.</p>
            </Empty>
          )}
        </Section>
        {contents && lists[contents.name] && (
          <ListContents name={contents.name} data={contents.data} onUnknown={lists[contents.name].on_unknown || "include"} />
        )}
        <Section title="Sources">
          {Object.keys(sources).length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Type</th>
                    <th>Contents</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(sources).map(([name, s]) => (
                    <tr key={name}>
                      <td>
                        <button
                          className="link record"
                          onClick={() => {
                            setSourceName(name);
                            setOriginalSource(name);
                            setSource(structuredClone(s));
                          }}
                        >
                          {name}
                        </button>
                      </td>
                      <td>{SOURCE_TYPES[s.type] || s.type}</td>
                      <td>{[s.mode, s.media_type, s.limit && `top ${s.limit}`].filter(Boolean).join(" · ") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="hint">No sources yet.</p>
          )}
        </Section>
        <Section title="Feed access">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (
                keyChanged &&
                keyStatus?.source === "environment" &&
                !window.confirm("The current key comes from an environment variable. Replace it with this key in the configuration?")
              )
                return;
              work(async () => {
                await save({ list_proxy: { ...credentials(), sources: {}, lists: {} } });
                setStored(keyChanged ? { api_key: key, source: "file" } : stored);
                setTmdb("");
              });
            }}
          >
            <Field
              label="List API key"
              htmlFor="list-key"
              help={
                keyStatus?.source === "environment"
                  ? "Set by an environment variable. Radarr and Sonarr use this key for the feed; it cannot open this interface."
                  : "Radarr and Sonarr use this key for the feed. It cannot open this interface."
              }
            >
              <div className="key-row">
                <input
                  id="list-key"
                  type={shown ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder="Generate or choose a private key"
                />
                <button
                  type="button"
                  className="secondary square"
                  aria-label={shown ? "Hide key" : "Show key"}
                  aria-pressed={shown}
                  disabled={!key}
                  onClick={() => setShown(!shown)}
                >
                  {shown ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || !key}
                  onClick={() =>
                    work(async () => {
                      await navigator.clipboard.writeText(key);
                      setCopied("key");
                    })
                  }
                >
                  <Copy size={15} aria-hidden /> {copied === "key" ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setKey(newKey());
                    setShown(true);
                    setCopied("");
                  }}
                >
                  <KeyRound size={15} aria-hidden /> Generate
                </button>
              </div>
            </Field>
            <Field label="TMDB token" htmlFor="list-tmdb" help="Needed for TMDB sources, and adds year and rating data.">
              <input
                id="list-tmdb"
                type="password"
                autoComplete="off"
                value={tmdb}
                onChange={(e) => setTmdb(e.target.value)}
                placeholder={doc.secrets["list_proxy.tmdb_token"]?.configured ? "Stored. Leave empty to keep it." : "TMDB read access token"}
              />
            </Field>
            <div className="form-foot">
              <button className="secondary" disabled={busy || (!keyChanged && !tmdb)}>
                Save keys
              </button>
              {keyChanged && <Pill tone="amber">Unsaved key</Pill>}
              {!keyChanged && keyStatus?.configured && <Pill tone="green">List key stored</Pill>}
            </div>
          </form>
        </Section>
      </div>
      <Modal
        open={sourceName !== null}
        onClose={() => setSourceName(null)}
        title={originalSource ? `Source ${originalSource}` : "New source"}
        footer={
          <button type="submit" form="source-form" className="primary" disabled={busy}>
            Save source
          </button>
        }
      >
        {error && (
          <p className="banner red" role="alert">
            {error}
          </p>
        )}
        <form
          id="source-form"
          onSubmit={(e) => {
            e.preventDefault();
            const name = sourceName || "";
            work(async () => {
              const old = sources[name] || {};
              const cleaned: Json = {
                ...Object.fromEntries(Object.keys(old).filter((k) => !(k in source)).map((k) => [k, null])),
                ...source,
              };
              for (const credential of ["client_id", "token"]) {
                const configured = doc.secrets[`list_proxy.sources.${name}.${credential}`]?.configured;
                const applicable = credential === "client_id" ? source.type === "trakt" : ["trakt", "tmdb", "plex_watchlist"].includes(source.type);
                if (configured && !(credential in source) && (old.type !== source.type || !applicable)) cleaned[credential] = null;
              }
              await save({ list_proxy: { ...credentials(), sources: { [name]: cleaned }, lists: {} } });
              setSourceName(null);
            });
          }}
        >
          <Field label="Name" htmlFor="source-name">
            <input
              id="source-name"
              value={sourceName || ""}
              onChange={(e) => setSourceName(e.target.value)}
              required
              pattern="[a-z0-9][a-z0-9_\-]*"
              placeholder="popular-movies"
            />
          </Field>
          <Field label="Type" htmlFor="source-type">
            <select
              id="source-type"
              value={source.type}
              onChange={(e) =>
                setSource(
                  e.target.value === "tmdb" || e.target.value === "trakt"
                    ? { type: e.target.value, mode: "popular", media_type: "movie", limit: 100 }
                    : e.target.value === "stevenlu"
                      ? { type: "stevenlu" }
                      : { type: "plex_watchlist" },
                )
              }
            >
              {Object.entries(SOURCE_TYPES).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {["tmdb", "trakt"].includes(source.type) && (
            <>
              <Field label="List" htmlFor="source-mode">
                <select
                  id="source-mode"
                  value={source.mode}
                  onChange={(e) => {
                    const mode = e.target.value;
                    setSource({
                      type: source.type,
                      mode,
                      ...(["popular", "trending"].includes(mode)
                        ? { media_type: "movie", limit: 100 }
                        : mode === "list"
                          ? { list_id: source.type === "tmdb" ? 1 : "", ...(source.type === "trakt" ? { user: "" } : {}) }
                          : mode === "collection"
                            ? { list_id: 1 }
                            : {}),
                    });
                  }}
                >
                  {["popular", "trending", "list", ...(source.type === "trakt" ? ["watchlist"] : ["collection"])].map((v) => (
                    <option key={v} value={v}>
                      {v === "list" ? "saved list" : v}
                    </option>
                  ))}
                </select>
              </Field>
              {["popular", "trending"].includes(source.mode) && (
                <>
                  <Field label="Media" htmlFor="source-media">
                    <select id="source-media" value={source.media_type} onChange={(e) => sourceField("media_type", e.target.value)}>
                      <option value="movie">Movies</option>
                      <option value="series">Series</option>
                    </select>
                  </Field>
                  <Field label="Limit" htmlFor="source-limit">
                    <input
                      id="source-limit"
                      className="short"
                      type="number"
                      min={1}
                      max={1000}
                      value={source.limit || 100}
                      onChange={(e) => sourceField("limit", Number(e.target.value))}
                    />
                  </Field>
                </>
              )}
              {source.mode === "collection" && (
                <Field label="Collection ID" htmlFor="source-collection" help="The number in the TMDB collection URL, for example 86311.">
                  <input
                    id="source-collection"
                    required
                    type="number"
                    min={1}
                    value={source.list_id || ""}
                    onChange={(e) => sourceField("list_id", Number(e.target.value))}
                  />
                </Field>
              )}
              {source.mode === "list" && (
                <>
                  <Field label="List ID" htmlFor="source-list">
                    <input
                      id="source-list"
                      required
                      type={source.type === "tmdb" ? "number" : "text"}
                      value={source.list_id || ""}
                      onChange={(e) => sourceField("list_id", source.type === "tmdb" ? Number(e.target.value) : e.target.value)}
                    />
                  </Field>
                  {source.type === "trakt" && (
                    <Field label="User" htmlFor="source-user">
                      <input id="source-user" value={source.user || ""} required onChange={(e) => sourceField("user", e.target.value)} />
                    </Field>
                  )}
                </>
              )}
              {source.type === "trakt" && (
                <Field label="Trakt client ID" htmlFor="source-client">
                  <input
                    id="source-client"
                    type="password"
                    placeholder="Leave empty to keep the stored ID"
                    onChange={(e) => {
                      if (e.target.value) sourceField("client_id", e.target.value);
                    }}
                  />
                </Field>
              )}
            </>
          )}
          {["trakt", "plex_watchlist", "tmdb"].includes(source.type) && (
            <Field label={source.type === "plex_watchlist" ? "Plex token" : "Access token"} htmlFor="source-token">
              <input
                id="source-token"
                type="password"
                placeholder="Leave empty to keep the stored token"
                onChange={(e) => {
                  if (e.target.value) sourceField("token", e.target.value);
                }}
              />
            </Field>
          )}
          {source.type === "stevenlu" && (
            <Field label="Source URL" htmlFor="source-url">
              <input
                id="source-url"
                type="url"
                value={source.url || "https://s3.amazonaws.com/popular-movies/movies.json"}
                onChange={(e) => sourceField("url", e.target.value)}
              />
            </Field>
          )}
        </form>
      </Modal>
    </>
  );
}

/** Why a title is in or out of the feed, from the stored refresh report (no re-evaluation). */
function reasonText(item: Json, onUnknown: string) {
  if (item.reason) return item.reason;
  if (item.unknown)
    return `Missing data to decide; this list ${onUnknown === "exclude" ? "leaves out" : "keeps"} unknown titles`;
  const matched = (item.evidence || []).filter((e: Json) => e.result === true).map((e: Json) => e.label || e.condition);
  if (item.decision === "excluded") return matched.join("; ") || "Exclusion condition matched";
  return "No exclusion condition matched";
}

function ListContents({ name, data, onUnknown }: { name: string; data: Json; onUnknown: string }) {
  const items: Json[] = [...(data.items || [])].sort(
    (a, b) => Number(a.decision === "excluded") - Number(b.decision === "excluded") || a.title.localeCompare(b.title),
  );
  return (
    <Section title={`Contents of ${name}`}>
      <p className="stats">
        {data.refreshed_at ? (
          <>
            <strong>{data.summary?.included ?? 0}</strong> in the feed · <strong>{data.summary?.excluded ?? 0}</strong> left out ·
            refreshed {at(data.refreshed_at)}
          </>
        ) : (
          "Not refreshed yet. Refresh this list to see its contents."
        )}
      </p>
      {data.error && <p className="banner red" role="alert">Last refresh failed: {data.error}</p>}
      {items.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Status</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, i) => (
                <tr key={i}>
                  <td>
                    {item.evidence?.length ? (
                      <details className="queue-why">
                        <summary>{item.title}</summary>
                        <Evidence items={item.evidence} />
                      </details>
                    ) : (
                      item.title
                    )}
                  </td>
                  <td>
                    <Pill tone={item.decision === "included" ? "green" : "red"}>
                      {item.decision === "included" ? "In feed" : "Left out"}
                    </Pill>
                  </td>
                  <td>{reasonText(item, onUnknown)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
