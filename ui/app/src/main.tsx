import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Clapperboard,
  History,
  Hourglass,
  ListChecks,
  LogOut,
  Menu,
  Rss,
  Settings as SettingsIcon,
  ShieldCheck,
} from "lucide-react";
import { api, setCsrf, type ConfigDocument, type Json } from "./api";
import { Library } from "./Library";
import { Rules } from "./Rules";
import { Lists } from "./Lists";
import { Records } from "./Records";
import { Settings, Setup } from "./Settings";
import "./style.css";

const NAV = [
  { route: "library", label: "Library", icon: Clapperboard },
  { route: "rules", label: "Rules", icon: ListChecks },
  { route: "lists", label: "Lists", icon: Rss },
  { route: "queue", label: "Grace queue", icon: Hourglass },
  { route: "exceptions", label: "Exceptions", icon: ShieldCheck },
  { route: "activity", label: "Activity", icon: History },
  {
    route: "settings",
    label: "Settings",
    icon: SettingsIcon,
    children: [
      ["settings/connections", "Connections"],
      ["settings/streaming", "Streaming"],
      ["settings/notifications", "Notifications"],
      ["settings/general", "General"],
    ],
  },
];

const TITLES: Record<string, string> = {
  library: "Library",
  rules: "Rules",
  lists: "Lists",
  queue: "Grace queue",
  exceptions: "Exceptions",
  activity: "Activity",
  settings: "Settings",
};

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="15" fill="var(--brand)" />
      <path d="M12.5 9.5v13l10-6.5z" fill="var(--header)" />
      <path d="M8 24 24 8" stroke="var(--header)" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M8 24 24 8" stroke="var(--brand-ink)" strokeWidth="1.2" strokeLinecap="round" />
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
  const page = first ? "setup" : TITLES[route[0]] ? route[0] : "library";
  const shared = { doc, busy, work, save, go, accept: setDoc, error };
  document.title = `${page === "setup" ? "Setup" : TITLES[page]} · Excludarr`;
  return (
    <div className="shell">
      <header className="topbar">
        <button className="icon-only menu-toggle" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Menu size={22} aria-hidden />
        </button>
        <a className="brand" href="#/library">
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
        ) : page === "settings" ? (
          <Settings {...shared} section={route[1] || "connections"} />
        ) : (
          <Library {...shared} />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
