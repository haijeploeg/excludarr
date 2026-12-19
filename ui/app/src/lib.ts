import type { Json } from "./api";

export type Tone = "red" | "amber" | "green" | "blue" | "violet" | "grey";

export const ACTIONS: Record<string, { label: string; tone: Tone; help: string }> = {
  delete_files: {
    label: "Delete files",
    tone: "red",
    help: "Delete the media files and stop monitoring. The entry stays, so it can come back later.",
  },
  delete: {
    label: "Remove from library",
    tone: "red",
    help: "Remove the entry from Radarr or Sonarr, optionally with its files.",
  },
  unmonitor: {
    label: "Unmonitor",
    tone: "amber",
    help: "Stop monitoring. Files stay where they are.",
  },
  monitor: {
    label: "Monitor",
    tone: "green",
    help: "Start monitoring again, optionally searching right away.",
  },
  tag: { label: "Add tag", tone: "blue", help: "Add a tag that other tools or rules can use." },
  import_exclusion: {
    label: "Import exclusion",
    tone: "violet",
    help: "Add an import exclusion so lists stop adding it again.",
  },
};

export const STEPS: Record<string, string> = {
  execute: "Acts on the next run",
  queue: "Enters the grace queue on the next run",
  wait: "Waiting in the grace queue",
  skip: "Skipped: an earlier rule already removes it",
  preview: "Preview only",
  protected: "Protected by an exception: never acted on",
};

/** What happens next for a match, honest about preview-only rules. */
export function stepText(m: Json, rule?: Json) {
  if (m.matched === false) return "Unknown data: never acted on";
  const step = STEPS[m.next_step] || m.next_step || "";
  if (rule && rule.preview !== false && m.next_step !== "skip" && m.next_step !== "protected") return `Preview only · once active: ${step.toLowerCase()}`;
  return step;
}

export const SERVICES: Record<string, { label: string; port: number; purpose: string }> = {
  radarr: { label: "Radarr", port: 7878, purpose: "Movies" },
  sonarr: { label: "Sonarr", port: 8989, purpose: "Series" },
  plex: { label: "Plex", port: 32400, purpose: "Leaving Soon collection and library refresh" },
  tautulli: { label: "Tautulli", port: 8181, purpose: "Watch history conditions" },
  seerr: { label: "Seerr", port: 5055, purpose: "Request conditions and request cleanup" },
};

export function bytes(n?: number | null) {
  if (n == null) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

/** A timestamp in the viewer's zone, or in `zone` when given (scheduled runs follow the scheduler timezone). */
export function when(iso?: string | null, zone?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  try {
    return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: zone });
  } catch {
    return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); // unknown zone name
  }
}

export function relative(iso?: string | null) {
  if (!iso) return "";
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 864e5);
  if (days === 0) return "today";
  return days > 0 ? `in ${days} day${days === 1 ? "" : "s"}` : `${-days} day${days === -1 ? "" : "s"} ago`;
}

const UNIT_WORDS: Record<string, string> = { h: "hour", d: "day", w: "week" };
export function splitDuration(s: unknown): [number, string] {
  const m = /^(\d+)([hdw])$/.exec(String(s ?? "").trim());
  return m ? [Number(m[1]), m[2]] : [0, "d"];
}
export function durationText(s: unknown) {
  const [n, u] = splitDuration(s);
  return `${n} ${UNIT_WORDS[u]}${n === 1 ? "" : "s"}`;
}
export function splitSize(s: unknown): [number, string] {
  const m = /^(\d+(?:\.\d+)?)(MB|GB|TB)$/.exec(String(s ?? "").trim());
  return m ? [Number(m[1]), m[2]] : [1, "GB"];
}

export const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String) : v == null || v === "" ? [] : [String(v)];
export const words = (v: unknown) => {
  const items = list(v);
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export function scheduleText(cron: unknown) {
  const c = String(cron || "");
  if (!c) return "No schedule of its own.";
  if (c === "* * * * *") return "Runs every minute.";
  const [min, hour, dom, month, dow, extra] = c.split(" ");
  const num = (s: string) => /^\d+$/.test(s);
  // A step only means "every N" when N divides the range; */7 restarts every hour.
  const step = (s: string, range: number) => {
    const n = Number(/^\*\/(\d+)$/.exec(s)?.[1]);
    return n && range % n === 0 ? n : 0;
  };
  const every = (n: number, unit: string) => (n === 1 ? unit : `${n} ${unit}s`);
  if (dow !== undefined && extra === undefined && month === "*") {
    const at = num(min) && num(hour) ? `${hour.padStart(2, "0")}:${min.padStart(2, "0")}` : "";
    if (dom === "*" && dow === "*") {
      if (hour === "*" && step(min, 60)) return `Runs every ${every(step(min, 60), "minute")}.`;
      if (hour === "*" && num(min)) return `Runs every hour at minute ${min}.`;
      if (min === "0" && step(hour, 24)) return `Runs every ${every(step(hour, 24), "hour")}.`;
      if (at) return `Runs every day at ${at}.`;
    }
    if (at && dom === "*" && /^[0-7]$/.test(dow)) return `Runs every ${WEEKDAYS[Number(dow)]} at ${at}.`;
    if (at && num(dom) && dow === "*") return `Runs on day ${dom} of every month at ${at}.`;
  }
  return `Runs on the cron schedule ${c}.`;
}

export function actionText(rule: Json) {
  const target = rule.target === "sonarr" ? "Sonarr" : "Radarr";
  switch (rule.action) {
    case "delete_files":
      return "delete its files";
    case "delete":
      return `remove it from ${target}${rule.delete_files ? " with its files" : ""}${rule.import_exclusion ? " and add an import exclusion" : ""}`;
    case "unmonitor":
      return "stop monitoring it";
    case "monitor":
      return `start monitoring it${rule.search ? " and search for it" : ""}`;
    case "tag":
      return `tag it “${rule.tag || "…"}”`;
    case "import_exclusion":
      return "add an import exclusion";
  }
  return String(rule.action || "…").replaceAll("_", " ");
}

export function itemNoun(rule: Json) {
  if (rule.target !== "sonarr") return "movie";
  return rule.level || "season";
}

/** Notification events in config order, with their UI labels (config.EVENTS). */
export const NOTIFY_EVENTS: [string, string][] = [
  ["leaving_soon", "Leaving soon"],
  ["action_done", "Action done"],
  ["action_failed", "Action failed"],
  ["left_queue", "Left the queue"],
  ["run_failed", "Run failed"],
  ["list_failed", "List refresh failed"],
];

const WIKI = "https://github.com/caronc/apprise/wiki";
export const NOTIFY_SERVICES: Record<string, { label: string; example: string; docs: string }> = {
  discord: { label: "Discord", example: "discord://webhook_id/webhook_token", docs: `${WIKI}/Notify_discord` },
  telegram: { label: "Telegram", example: "tgram://bot_token/chat_id", docs: `${WIKI}/Notify_telegram` },
  ntfy: { label: "ntfy", example: "ntfy://ntfy.sh/topic", docs: `${WIKI}/Notify_ntfy` },
  pushover: { label: "Pushover", example: "pover://user_key@app_token", docs: `${WIKI}/Notify_pushover` },
  email: { label: "Email", example: "mailtos://user:password@smtp.example.com", docs: `${WIKI}/Notify_email` },
  slack: { label: "Slack", example: "slack://TokenA/TokenB/TokenC/#channel", docs: `${WIKI}/Notify_slack` },
  gotify: { label: "Gotify", example: "gotifys://gotify.example.com/token", docs: `${WIKI}/Notify_gotify` },
  other: { label: "Other", example: "schema://…", docs: `${WIKI}#notification-services` },
};

/** A config id for a new channel: lowercase slug, unique among taken. */
export function channelId(name: string, taken: string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "channel";
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** List source names a rule for target can use; mirrors ListProxyConfig.check_source. */
export function sourcesFor(target: string, sources: Record<string, any> = {}): string[] {
  return Object.entries(sources)
    .filter(([, s]) =>
      target === "sonarr"
        ? !(s.type === "stevenlu" || s.mode === "collection" || s.media_type === "movie")
        : s.media_type !== "series",
    )
    .map(([name]) => name);
}
