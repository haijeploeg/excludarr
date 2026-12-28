import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ChartColumn,
  Clapperboard,
  History,
  Hourglass,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Rss,
  ScrollText,
  Settings as SettingsIcon,
  ShieldCheck,
} from "lucide-react";
import { api, setCsrf, type ConfigDocument, type Json } from "./api";
import { Library } from "./Library";
import { Overview } from "./Overview";
import { usePreview } from "./preview";
import { Rules } from "./Rules";
import { Lists } from "./Lists";
import { Records } from "./Records";
import { Stats } from "./Stats";
import { Logs } from "./Logs";
import { Settings, Setup } from "./Settings";
import "./style.css";

const NAV = [
  { route: "overview", label: "Overview", icon: LayoutDashboard },
  { route: "library", label: "Library", icon: Clapperboard },
  { route: "rules", label: "Rules", icon: ListChecks },
  { route: "lists", label: "Lists", icon: Rss },
  { route: "queue", label: "Grace queue", icon: Hourglass },
  { route: "exceptions", label: "Exceptions", icon: ShieldCheck },
  { route: "activity", label: "Activity", icon: History },
  { route: "stats", label: "Stats", icon: ChartColumn },
  { route: "logs", label: "Logs", icon: ScrollText },
  {
    route: "settings",
    label: "Settings",
    icon: SettingsIcon,
    children: [
      ["settings/connections", "Connections"],
      ["settings/streaming", "Streaming"],
      ["settings/notifications", "Notifications"],
      ["settings/schedule", "Schedule"],
      ["settings/general", "General"],
    ],
  },
];

const TITLES: Record<string, string> = {
  overview: "Overview",
  library: "Library",
  rules: "Rules",
  lists: "Lists",
  queue: "Grace queue",
  exceptions: "Exceptions",
  activity: "Activity",
  stats: "Stats",
  logs: "Logs",
  settings: "Settings",
};

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden>
      <g stroke="var(--brand)" strokeWidth="6.5" strokeLinecap="round">
        <path d="M24 8 8 24" opacity="0.4" />
        <path d="M8 8l16 16" />
      </g>
    </svg>
  );
}

const readRoute = () => location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);

function useRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const on = () => setRoute(readRoute());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

function RuntimeStatus() {
  const [s, setS] = useState<Json | null>(null);
  useEffect(() => {
    let alive = true;
    const poll = () =>
      api("/runtime")
        .then((r) => alive && setS(r))
        .catch(() => {});
    poll();
    const t = setInterval(poll, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  if (!s) return null;
  const [tone, text] = s.error
    ? ["red", s.error]
    : s.restart_required
      ? ["amber", "Restart required"]
      : s.pending
        ? ["amber", "Applying saved changes…"]
        : s.running
          ? ["green", "Scheduler running"]
          : ["grey", "Scheduler stopped"];
  return (
    <span className={`runtime ${tone}`} role="status">
      <span className="dot" aria-hidden />
      {text}
    </span>
  );
}

function Auth({ session, onDone }: { session: Json; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const setup = session.setup_required;
  return (
    <main className="auth">
      <form
        className="auth-card"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await api(setup ? "/auth/setup" : "/auth/login", Object.fromEntries(new FormData(e.currentTarget)));
            await onDone();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="auth-brand">
          <Logo />
          <span>Excludarr</span>
        </div>
        <h1>{setup ? "Create your administrator login" : "Sign in"}</h1>
        <p className="help">
          {setup ? "This password protects Excludarr. You connect Radarr and Sonarr next." : "Sign in to manage your library and rules."}
        </p>
        {setup && (
          <label className="stack">
            Setup code
            <input name="code" maxLength={256} required autoComplete="off" autoCapitalize="none" spellCheck={false} />
            <span className="help">Printed in the Excludarr log at startup (docker logs excludarr).</span>
          </label>
        )}
        <label className="stack">
          {setup ? "New password" : "Password"}
          <input
            name="password"
            type="password"
            minLength={setup ? 12 : 1}
            maxLength={1024}
            required
            autoFocus
            autoComplete={setup ? "new-password" : "current-password"}
          />
        </label>
        {setup && <p className="help">At least 12 characters.</p>}
        {error && (
          <p className="banner red" role="alert">
            {error}
          </p>
        )}
        <button className="primary block" disabled={busy}>
          {busy ? "One moment…" : setup ? "Create administrator" : "Sign in"}
        </button>
      </form>
    </main>
  );
}

function App() {
  const [session, setSession] = useState<Json | null>(null);
  const [doc, setDoc] = useState<ConfigDocument>({ data: {}, secrets: {}, revision: "absent" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const route = useRoute();
  const preview = usePreview(doc.revision);
  const [records, setRecords] = useState<Record<string, number>>({});
  async function load() {
    const s = await api("/auth/status");
    setCsrf(s.csrf || "");
    if (s.authenticated) setDoc(await api("/config"));
    setSession(s);
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    setError("");
    setNotice("");
    setMenu(false);
  }, [route.join("/")]);
  // Sidebar counts: the two record lists are cheap database reads, refreshed per navigation.
  useEffect(() => {
    if (!session?.authenticated || doc.revision === "absent") return;
    Promise.all([api("/records/Grace queue"), api("/records/Exceptions")])
      .then(([queue, exceptions]) => setRecords({ queue: queue.items.length, exceptions: exceptions.items.length }))
      .catch(() => setRecords({}));
  }, [route.join("/"), session?.authenticated, doc.revision]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);
  async function work(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(patch: Json) {
    const next = await api("/config", { patch, revision: doc.revision }, "PATCH");
    setDoc(next);
    setNotice("Saved.");
    return next;
  }
  const go = (r: string) => {
    location.hash = "#/" + r;
  };
  if (!session)
    return (
      <main className="auth">
        <p role={error ? "alert" : "status"}>{error || "Loading…"}</p>
      </main>
    );
  if (!session.authenticated) return <Auth session={session} onDone={load} />;
  const first = doc.revision === "absent";
  const page = first ? "setup" : TITLES[route[0]] ? route[0] : "overview";
  // Matches, not titles: the grace queue also counts every season and every rule on its own.
  const counts: Record<string, number | undefined> = { ...records, library: preview?.summary?.matches };
  const shared = { doc, busy, work, save, go, accept: setDoc, notify: setNotice, error };
  document.title = `${page === "setup" ? "Setup" : TITLES[page]} · Excludarr`;
  return (
    <div className="shell">
      <header className="topbar">
        <button className="icon-only menu-toggle" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Menu size={22} aria-hidden />
        </button>
        <a className="brand" href="#/overview">
          <Logo />
          <span>Excludarr</span>
        </a>
        <div className="topbar-end">
          {!first && <RuntimeStatus />}
          <button
            className="icon-only"
            aria-label="Sign out"
            title="Sign out"
            onClick={() =>
              work(async () => {
                await api("/auth/logout", {});
                await load();
              })
            }
          >
            <LogOut size={20} aria-hidden />
          </button>
        </div>
      </header>
      {!first && (
        <nav className={"sidebar" + (menu ? " open" : "")} aria-label="Main">
          <ul>
            {NAV.map((n) => (
              <li key={n.route}>
                <a href={`#/${n.children ? n.children[0][0] : n.route}`} aria-current={page === n.route ? "page" : undefined}>
                  <n.icon size={20} aria-hidden />
                  {n.label}
                  {!!counts[n.route] && (
                    <span className="nav-count">
                      {counts[n.route]}
                      <span className="sr-only"> items</span>
                    </span>
                  )}
                </a>
                {n.children && page === n.route && (
                  <ul>
                    {n.children.map(([r, label]) => (
                      <li key={r}>
                        <a href={`#/${r}`} aria-current={route.join("/") === r || (r.endsWith("connections") && route.length < 2) ? "page" : undefined}>
                          {label}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {session.version && <p className="version">Version {session.version}</p>}
        </nav>
      )}
      <main className="main">
        {(error || notice) && (
          <div className="flash">
            {error ? (
              <p className="banner red" role="alert">
                {error}
              </p>
            ) : (
              <p className="banner green" role="status">
                {notice}
              </p>
            )}
          </div>
        )}
        {page === "setup" ? (
          <Setup {...shared} />
        ) : page === "rules" ? (
          <Rules {...shared} route={route.slice(1)} />
        ) : page === "lists" ? (
          <Lists {...shared} />
        ) : page === "queue" || page === "exceptions" || page === "activity" ? (
          <Records {...shared} page={page} />
        ) : page === "stats" ? (
          <Stats {...shared} />
        ) : page === "logs" ? (
          <Logs />
        ) : page === "settings" ? (
          <Settings {...shared} section={route[1] || "connections"} />
        ) : page === "library" ? (
          <Library {...shared} />
        ) : (
          <Overview {...shared} />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
