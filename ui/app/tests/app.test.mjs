import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { JSDOM } from "jsdom";
const directory = "../../src/excludarr/web/static/assets/";
const bundle = await readFile(
  directory + (await readdir(directory)).find((f) => f.endsWith(".js")),
  "utf8",
);
async function render(routes) {
  const calls = [];
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
    url: "http://localhost",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  dom.window.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    const value = routes[url] ?? {};
    return {
      ok: !value.error,
      json: async () => (value.error ? { detail: value.error } : value),
    };
  };
  dom.window.structuredClone = structuredClone;
  dom.window.eval(bundle);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 40));
  await settle();
  return { dom, calls, document: dom.window.document, settle };
}
test("first launch asks for administrator credentials before integration keys", async () => {
  const { dom, document } = await render({
    "/api/auth/status": { setup_required: true, authenticated: false },
  });
  assert.match(document.body.textContent, /Create your administrator login/);
  assert.equal(document.querySelector("[name=password]").minLength, 12);
  assert.equal(document.querySelector("[name=token]"), null);
  assert.doesNotMatch(document.body.textContent, /setup token/i);
  assert.doesNotMatch(document.body.textContent, /Test connection/);
  dom.window.close();
});
test("authenticated fresh install opens real setup and empty provider state", async () => {
  const { dom, document } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "absent", data: {}, secrets: {} },
  });
  assert.match(document.body.textContent, /Connect your library/);
  assert.match(document.body.textContent, /Finish setup/);
  assert.match(document.body.textContent, /No services selected/);
  assert.ok(document.querySelector("input[type=url]") === null);
  dom.window.close();
});
test("library selects several titles and adds exceptions for them, reporting failures", async (t) => {
  const movie = (id, title) => ({
    key: `radarr:movie:${id}`,
    title,
    size_bytes: 1,
    rule: "Movies",
  });
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: { rules: [{ name: "Movies" }] },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/preview": {
      rules: [
        {
          name: "Movies",
          matches: [movie(1, "Alpha"), movie(2, "Bravo"), movie(3, "Charlie")],
        },
      ],
      summary: {},
    },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/library";
  await settle();
  const button = (text) =>
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent.trim() === text,
    );
  const bar = () => document.querySelector(".select-bar");
  const checked = () =>
    [...document.querySelectorAll(".media-card input:checked")].map((c) =>
      c.getAttribute("aria-label"),
    );
  assert.equal(document.querySelector(".media-card input"), null);
  button("Select").click();
  await settle();
  assert.equal(bar(), null);
  const cards = document.querySelectorAll("label.media-card");
  cards[0].click();
  cards[1].click();
  await settle();
  // A click selects instead of opening the details.
  assert.equal(document.querySelector("dialog"), null);
  assert.deepEqual(checked(), ["Select Alpha", "Select Bravo"]);
  assert.match(bar().textContent, /^2 selected/);
  button("Select all shown").click();
  await settle();
  assert.match(bar().textContent, /^3 selected/);
  button("Add exception").click();
  await settle();
  assert.match(
    document.querySelector("dialog").textContent,
    /Protect 3 titles from every rule\?.*Alpha, Bravo, Charlie/,
  );
  assert.equal(calls.some((c) => c.url === "/api/exceptions/add"), false);
  const fetch = dom.window.fetch;
  dom.window.fetch = (url, options) =>
    options?.body?.includes("radarr:movie:2")
      ? (calls.push({ url, options }),
        Promise.resolve({ ok: false, json: async () => ({ detail: "No" }) }))
      : fetch(url, options);
  button("Add 3 exceptions").click();
  await settle();
  const added = () =>
    calls
      .filter((c) => c.url === "/api/exceptions/add")
      .map((c) => JSON.parse(c.options.body));
  assert.deepEqual(added(), [
    { rule: "*", item_key: "radarr:movie:1", title: "Alpha" },
    { rule: "*", item_key: "radarr:movie:2", title: "Bravo" },
    { rule: "*", item_key: "radarr:movie:3", title: "Charlie" },
  ]);
  assert.match(document.body.textContent, /2 of 3 added; 1 failed/);
  // The failed title stays selected for another try.
  assert.deepEqual(checked(), ["Select Bravo"]);
  assert.match(bar().textContent, /^1 selected/);
  dom.window.fetch = fetch;
  button("Add exception").click();
  await settle();
  button("Add 1 exception").click();
  await settle();
  assert.equal(added().length, 4);
  assert.match(document.body.textContent, /1 exception added/);
  assert.equal(bar(), null);
  assert.equal(button("Select").getAttribute("aria-pressed"), "false");
  assert.equal(document.querySelector(".media-card input"), null);
});
test("library starts empty and never inserts prototype titles", async () => {
  const { dom, document } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data: { rules: [] }, secrets: {} },
    "/api/runtime": { pending: false },
  });
  assert.match(document.body.textContent, /Start with a rule/);
  assert.equal(
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Refresh",
    ).disabled,
    true,
  );
  assert.doesNotMatch(
    document.body.textContent,
    /The Matrix|Fight Club|Demo daemon/,
  );
  dom.window.close();
});
test("server validation errors remain visible and do not pretend to save", async () => {
  const { dom, document, settle, calls } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "absent", data: {}, secrets: {} },
  });
  dom.window.fetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: false,
      json: async () => ({
        detail: "Configuration changed; reload before saving",
      }),
    };
  };
  document
    .querySelector("form")
    .dispatchEvent(
      new dom.window.Event("submit", { bubbles: true, cancelable: true }),
    );
  await settle();
  assert.match(
    document.querySelector("[role=alert]").textContent,
    /reload before saving/,
  );
  assert.equal(calls.at(-1).options.headers["X-CSRF-Token"], "test-csrf");
  assert.doesNotMatch(document.body.textContent, /Saved\./);
  dom.window.close();
});

test("saving a new rule twice updates the same rule", async (t) => {
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: { rules: [], integrations: { radarr: { url: "http://radarr" } } },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/conditions": [],
  });
  t.after(() => dom.window.close());
  const patches = [];
  dom.window.fetch = async (url, options = {}) => {
    if (url === "/api/config" && options.method === "PATCH") {
      const body = JSON.parse(options.body);
      patches.push(body.patch);
      return {
        ok: true,
        json: async () => ({
          revision: String(patches.length),
          data: {
            rules: body.patch.rules,
            integrations: { radarr: { url: "http://radarr" } },
          },
          secrets: {},
        }),
      };
    }
    return {
      ok: true,
      json: async () => (url === "/api/conditions" ? [] : {}),
    };
  };
  dom.window.location.hash = "#/rules";
  await settle();
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent === "New rule")
    .click();
  await settle();
  for (let i = 0; i < 2; i++) {
    document
      .querySelector("form")
      .dispatchEvent(
        new dom.window.Event("submit", { bubbles: true, cancelable: true }),
      );
    await settle();
  }
  assert.equal(patches.length, 2);
  assert.equal(patches[0].rules.length, 1);
  assert.equal(patches[1].rules.length, 1);
  dom.window.close();
});

test("changing a stored Trakt source to StevenLu explicitly removes old credentials", async (t) => {
  const config = {
    revision: "current",
    data: {
      rules: [],
      list_proxy: {
        sources: {
          popular: {
            type: "trakt",
            mode: "popular",
            media_type: "movie",
            limit: 100,
          },
        },
        lists: {},
      },
    },
    secrets: {
      "list_proxy.api_key": { configured: true, source: "file" },
      "list_proxy.sources.popular.client_id": {
        configured: true,
        source: "file",
      },
    },
  };
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": config,
    "/api/runtime": {},
    "/api/conditions": [],
  });
  t.after(() => dom.window.close());
  const patches = [];
  dom.window.fetch = async (url, options = {}) => {
    if (url === "/api/config" && options.method === "PATCH")
      patches.push(JSON.parse(options.body).patch);
    return {
      ok: true,
      json: async () => (url === "/api/conditions" ? [] : config),
    };
  };
  dom.window.location.hash = "#/lists";
  await settle();
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent.includes("popular") && b.classList.contains("record"))
    .click();
  await settle();
  const select = [...document.querySelectorAll("select")].find((s) =>
    [...s.options].some((o) => o.value === "stevenlu"),
  );
  select.value = "stevenlu";
  select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await settle();
  document
    .querySelector("#source-form")
    .dispatchEvent(
      new dom.window.Event("submit", { bubbles: true, cancelable: true }),
    );
  await settle();
  assert.equal(patches[0].list_proxy.sources.popular.client_id, null);
});

test("editing valid streaming rules accepts a single offer-type string", async (t) => {
  const rule = {
    name: "Streaming",
    target: "radarr",
    action: "unmonitor",
    preview: true,
    when: {
      streaming: { providers: "my_providers", monetization: "flatrate" },
    },
  };
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: {
        rules: [rule],
        integrations: { radarr: { url: "http://radarr" } },
      },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/conditions": [],
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/rules/Streaming";
  await settle();
  const pressed = [
    ...document.querySelectorAll('[aria-label="Offer types"] [aria-pressed="true"]'),
  ].map((b) => b.textContent);
  assert.deepEqual(pressed, ["subscription"]);
});

test("library loads automatically and shows a title once with all matching rules", async (t) => {
  const match = {
    key: "radarr:movie:1",
    title: "Shared movie",
    size_bytes: 1000,
    action: "Stop monitoring",
    evidence: [],
    next_step: "preview",
  };
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: { rules: [{ name: "Streaming" }, { name: "Watched" }] },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/preview": {
      rules: [
        { name: "Streaming", matches: [{ ...match, rule: "Streaming" }] },
        { name: "Watched", matches: [{ ...match, rule: "Watched" }] },
      ],
      summary: {},
    },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/library";
  await settle();
  assert.equal(calls.filter((c) => c.url === "/api/preview").length, 1);
  assert.equal(document.querySelectorAll(".media-card").length, 1);
  assert.match(document.querySelector(".media-card").textContent, /Streaming/);
  assert.match(document.querySelector(".media-card").textContent, /Watched/);
  assert.match(document.body.textContent, /1 title.*2 rule matches/);
  [...document.querySelectorAll("button")]
    .find((b) => b.textContent === "Refresh")
    .click();
  await settle();
  assert.equal(calls.filter((c) => c.url === "/api/preview").length, 2);
  assert.equal(document.querySelectorAll(".media-card").length, 1);
});

test("library lists protected titles only under the Protected chip and removes the exception", async (t) => {
  const movie = (id, title, extra = {}) => ({
    key: `radarr:movie:${id}`, title, media: "movie", rule: "Streaming", size_bytes: 100,
    action: "Delete files and disable monitoring", evidence: [], next_step: "execute", ...extra,
  });
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: { rules: [{ name: "Streaming", action: "delete_files", preview: false }] },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/preview": {
      rules: [
        {
          name: "Streaming",
          matches: [
            movie(1, "Matrix (1999)"),
            movie(2, "Heat (1995)", {
              next_step: "protected",
              exceptions: [{ rule: "*", item_key: "radarr:movie:2" }],
            }),
          ],
        },
      ],
      summary: { unique_titles: 1 },
    },
    "/api/exceptions/remove": { ok: true },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/library";
  await settle();
  const cards = () => [...document.querySelectorAll(".media-card")].map((c) => c.textContent);
  const chip = (label) =>
    [...document.querySelectorAll("button.chip")].find((b) => b.textContent.startsWith(label));
  assert.equal(cards().length, 1);
  assert.match(cards()[0], /Delete files.*Matrix/);
  assert.match(document.querySelector(".stats").textContent, /1 title · 1 rule match /);
  assert.equal(chip("All").textContent, "All 1");
  assert.equal(chip("Protected").textContent, "Protected 1");
  chip("Protected").click();
  await settle();
  assert.equal(cards().length, 1);
  assert.match(cards()[0], /Protected.*Heat/);
  assert.doesNotMatch(cards()[0], /Delete files/);
  document.querySelector(".media-card").click();
  await settle();
  const buttons = () => [...document.querySelectorAll("dialog button, .details button")];
  assert.match(document.querySelector(".details .step").textContent, /Protected by an exception/);
  assert.ok(!buttons().some((b) => /Add exception/.test(b.textContent)));
  buttons().find((b) => /Remove exception/.test(b.textContent)).click();
  await settle();
  const removal = calls.find((c) => c.url === "/api/exceptions/remove");
  assert.deepEqual(JSON.parse(removal.options.body), { rule: "*", item_key: "radarr:movie:2" });
  assert.equal(calls.filter((c) => c.url === "/api/preview").length, 2);
});

test("library folds seasons into their series, filters by state and searches by title", async (t) => {
  const unit = (key, title, media, rule, extra = {}) => ({
    key, title, media, rule, size_bytes: 100, evidence: [], next_step: "preview", ...extra,
  });
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: {
        rules: [
          { name: "Old seasons", action: "unmonitor" },
          { name: "Streaming", action: "delete_files" },
        ],
      },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/preview": {
      rules: [
        {
          name: "Old seasons",
          matches: [
            unit("sonarr:season:7:1", "Thrones – S01", "season", "Old seasons"),
            unit("sonarr:season:7:2", "Thrones – S02", "season", "Old seasons", { matched: false }),
          ],
        },
        { name: "Streaming", matches: [unit("radarr:movie:1", "Matrix (1999)", "movie", "Streaming")] },
      ],
      summary: {},
    },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/library";
  await settle();
  const cards = () => [...document.querySelectorAll(".media-card")].map((c) => c.textContent);
  assert.equal(cards().length, 2);
  assert.match(cards()[0], /Unmonitor.*2 seasons.*Thrones200 Bseries/);
  assert.match(document.querySelector(".stats").textContent, /2 titles · 3 rule matches/);
  const chip = (label) =>
    [...document.querySelectorAll("button.chip")].find((b) => b.textContent.startsWith(label));
  assert.equal(chip("Unknown").textContent, "Unknown 1");
  chip("Unknown").click();
  await settle();
  assert.equal(cards().length, 1);
  chip("All").click();
  const search = document.querySelector('input[type="search"]');
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(search, "matr");
  search.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await settle();
  assert.equal(cards().length, 1);
  assert.match(cards()[0], /Matrix/);
  // The details list each season under the series, and the exception covers the whole title.
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(search, "");
  search.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await settle();
  document.querySelector(".media-card").click();
  await settle();
  assert.deepEqual(
    [...document.querySelectorAll(".match-item")].map((h) => h.textContent),
    ["Thrones – S01 100 B", "Thrones – S02 100 B"],
  );
});

test("library shows the streaming services of a title as neutral pills", async (t) => {
  const unit = (key, title, media, providers) => ({
    key, title, media, rule: "Streaming", size_bytes: 100, next_step: "preview",
    evidence: [
      { condition: "added", result: true, observed: { added: "2020-01-01T00:00:00+00:00" } },
      ...(providers
        ? [{
            condition: "streaming",
            result: true,
            observed: {
              matched_offers: providers.map((provider, i) => ({
                provider_id: i, type: "FLATRATE", quality: "HD", ...(provider && { provider }),
              })),
            },
          }]
        : []),
    ],
  });
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: { rules: [{ name: "Streaming", action: "delete_files" }] },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/preview": {
      rules: [
        {
          name: "Streaming",
          matches: [
            unit("sonarr:season:7:1", "Thrones – S01", "season", ["Netflix", "disney Plus"]),
            unit("sonarr:season:7:2", "Thrones – S02", "season", ["Netflix", "Apple TV", null]),
            unit("radarr:movie:1", "Matrix (1999)", "movie", ["Netflix", "Max", "Hulu", "Apple TV", "Videoland"]),
            unit("radarr:movie:2", "Solaris (1972)", "movie"),
          ],
        },
      ],
      summary: {},
    },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/library";
  await settle();
  const pills = (root) => [...root.querySelectorAll(".pill.provider")].map((p) => p.textContent);
  const card = (name) =>
    [...document.querySelectorAll(".media-card")].find((c) => c.textContent.includes(name));
  // Seasons merge into the series: deduplicated, sorted without regard to case, nameless offers left out.
  assert.deepEqual(pills(card("Thrones")), ["Apple TV", "disney Plus", "Netflix"]);
  assert.deepEqual(pills(card("Matrix")), ["Apple TV", "Hulu", "Max", "+2Netflix, Videoland"]);
  const more = card("Matrix").querySelector(".pill.provider[title]");
  assert.equal(more.title, "Apple TV, Hulu, Max, Netflix, Videoland");
  assert.equal(more.querySelector(".sr-only").textContent, "Netflix, Videoland");
  assert.equal(card("Solaris").querySelector(".providers"), null);
  // Providers carry no action tone.
  assert.equal(document.querySelector(".pill.provider").className, "pill provider");
});

test("library sorts titles by the chosen order and remembers it", async (t) => {
  const movie = (id, title, size_bytes, year, added) => ({
    key: `radarr:movie:${id}`, title, size_bytes, year, added, rule: "Movies",
  });
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data: { rules: [{ name: "Movies" }] }, secrets: {} },
    "/api/runtime": {},
    "/api/preview": {
      rules: [
        {
          name: "Movies",
          matches: [
            movie(1, "Bravo", 2, null, null),
            movie(2, "alpha", 1, 1999, "2020-01-02T00:00:00+00:00"),
            movie(3, "Charlie", 5, 2010, "2020-01-01T00:00:00+00:00"),
          ],
        },
      ],
      summary: {},
    },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/library";
  await settle();
  const titles = () =>
    [...document.querySelectorAll(".media-card")].map((c) =>
      ["alpha", "Bravo", "Charlie"].find((name) => c.textContent.includes(name)),
    );
  const select = [...document.querySelectorAll("label")]
    .find((l) => l.textContent.includes("Sort titles by"))
    .querySelector("select");
  const expected = {
    "": ["Bravo", "alpha", "Charlie"],
    title: ["alpha", "Bravo", "Charlie"],
    size: ["Charlie", "Bravo", "alpha"],
    date: ["Charlie", "alpha", "Bravo"],
    year: ["alpha", "Charlie", "Bravo"],
  };
  for (const [value, order] of Object.entries(expected)) {
    select.value = value;
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    await settle();
    assert.deepEqual(titles(), order, value);
  }
  assert.equal(dom.window.localStorage.getItem("excludarr.sort"), "year");
});

test("same title text with different media IDs remains separate", async (t) => {
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: { rules: [{ name: "Movies" }] },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/preview": {
      rules: [
        {
          name: "Movies",
          matches: [1, 2].map((id) => ({
            key: `radarr:movie:${id}`,
            title: "Same name",
            size_bytes: 1,
            rule: "Movies",
          })),
        },
      ],
      summary: {},
    },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/library";
  await settle();
  assert.equal(document.querySelectorAll(".media-card").length, 2);
});

test("rule list reads each rule as a sentence with negation folded in", async (t) => {
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: {
        integrations: { radarr: { url: "http://radarr" } },
        rules: [
          {
            name: "Monitor again",
            target: "radarr",
            action: "monitor",
            search: true,
            when: { all: [{ monitored: false }, { not: { streaming: "my_providers" } }] },
            unless: [{ tag: ["keep", "pinned"] }],
          },
        ],
      },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/preview": { rules: [], summary: {} },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/rules";
  await settle();
  const sentence = document.querySelector(".rule-sentence").textContent;
  assert.match(sentence, /For each movie in Radarr that is not monitored and is not streaming on my services/);
  assert.match(sentence, /unless it is tagged keep or pinned/);
  assert.match(sentence, /start monitoring it and search for it right away/);
});

test("notifications settings add a channel with per-service help and events", async (t) => {
  const config = { revision: "current", data: { rules: [], notifications: {} }, secrets: {} };
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": config,
    "/api/runtime": {},
    "/api/conditions": [],
  });
  t.after(() => dom.window.close());
  const patches = [];
  dom.window.fetch = async (url, options = {}) => {
    if (url === "/api/config" && options.method === "PATCH")
      patches.push(JSON.parse(options.body).patch);
    return { ok: true, json: async () => (url === "/api/conditions" ? [] : config) };
  };
  const type = (el, value) => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(el, value);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };
  dom.window.location.hash = "#/settings/notifications";
  await settle();
  [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Add channel")).click();
  await settle();
  const service = document.querySelector("#notify-service");
  service.value = "telegram";
  service.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await settle();
  assert.match(document.querySelector("#notify-url").placeholder, /tgram:\/\//);
  [...document.querySelectorAll("label.check")]
    .find((l) => l.textContent.includes("Action done"))
    .querySelector("input")
    .click();
  type(document.querySelector("#notify-name"), "My Phone");
  type(document.querySelector("#notify-url"), "tgram://bot/chat");
  await settle();
  document
    .querySelector("#notification-form")
    .dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await settle();
  const channel = patches[0].notifications["my-phone"];
  assert.equal(channel.service, "telegram");
  assert.equal(channel.apprise_url, "tgram://bot/chat");
  assert.ok(!channel.events.includes("action_done") && !channel.events.includes("left_queue"));
  assert.ok(channel.events.includes("leaving_soon"));
});

test("a stored notification channel never shows its Apprise URL", async (t) => {
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: { rules: [], notifications: { phone: { name: "Phone", service: "ntfy", events: ["run_failed"] } } },
      secrets: { "notifications.phone.apprise_url": { configured: true, source: "file" } },
    },
    "/api/runtime": {},
    "/api/conditions": [],
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/settings/notifications";
  await settle();
  assert.match(document.body.textContent, /Phone.*1 event/s);
  [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Phone")).click();
  await settle();
  const url = document.querySelector("#notify-url");
  assert.equal(url.placeholder, "••••••••");
  assert.equal(url.value, "");
  assert.match(document.body.textContent, /Stored\. Leave empty to keep it\./);
});

test("rule editor offers is on list with configured sources", async (t) => {
  const data = {
    rules: [],
    integrations: { radarr: { url: "http://radarr" } },
    list_proxy: { sources: { marvel: { type: "tmdb", mode: "collection", list_id: 86311 } } },
  };
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data, secrets: {} },
    "/api/runtime": {},
    "/api/conditions": [],
  });
  t.after(() => dom.window.close());
  const patches = [];
  dom.window.fetch = async (url, options = {}) => {
    if (url === "/api/config" && options.method === "PATCH") {
      const body = JSON.parse(options.body);
      patches.push(body.patch);
      return { ok: true, json: async () => ({ revision: "1", data: { ...data, rules: body.patch.rules }, secrets: {} }) };
    }
    return { ok: true, json: async () => (url === "/api/conditions" ? [] : {}) };
  };
  dom.window.location.hash = "#/rules";
  await settle();
  [...document.querySelectorAll("button")].find((b) => b.textContent === "New rule").click();
  await settle();
  const adds = [...document.querySelectorAll("button")].filter((b) => b.textContent.includes("Add condition"));
  adds[adds.length - 1].click();
  await settle();
  [...document.querySelectorAll(".picker button")].find((b) => b.textContent.startsWith("is on list")).click();
  await settle();
  assert.match(document.body.textContent, /is on list marvel/);
  document.querySelector("form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await settle();
  assert.deepEqual(patches[0].rules[0].unless.at(-1), { in_list: "marvel" });
});

test("lists page offers TMDB collections as a source", async (t) => {
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data: { rules: [], list_proxy: { sources: {}, lists: {} } }, secrets: {} },
    "/api/runtime": {},
    "/api/conditions": [],
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/lists";
  await settle();
  [...document.querySelectorAll("button")].find((b) => b.textContent.includes("New source")).click();
  await settle();
  const mode = document.querySelector("#source-mode");
  assert.ok([...mode.options].some((o) => o.value === "collection"));
});

test("saving the first list creates the feed key it needs, later ones keep it", async (t) => {
  const list_proxy = { sources: { stevenlu: { type: "stevenlu" } }, lists: {} };
  const config = { revision: "current", data: { rules: [], list_proxy }, secrets: {} };
  const routes = {
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": config,
    "/api/runtime": {},
    "/api/conditions": [],
    "/api/feed-key": { api_key: "stored", source: "file" },
  };
  const { dom, document, calls, settle } = await render(routes);
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/lists";
  await settle();
  const saveList = async (name) => {
    [...document.querySelectorAll("button")].find((b) => b.textContent.includes("New list")).click();
    await settle();
    assert.match(document.body.textContent, /Titles that match are left out of the feed/);
    const input = document.querySelector("#list-name");
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(input, name);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    document.querySelector("form .check input").click();
    await settle();
    routes["/api/config"] = { ...config, secrets: { "list_proxy.api_key": { configured: true, source: "file" } } };
    [...document.querySelectorAll("button")].find((b) => b.textContent === "Save list").click();
    await settle();
    const patches = calls.filter((c) => c.options.method === "PATCH");
    return JSON.parse(patches[patches.length - 1].options.body).patch.list_proxy;
  };
  const first = await saveList("movies");
  assert.match(first.api_key, /^[\w-]{43}$/);
  assert.deepEqual(first.lists.movies.sources, ["stevenlu"]);
  assert.equal("api_key" in (await saveList("more")), false);
});

test("is on list only offers sources that fit the rule target and keeps one checked", async (t) => {
  const data = {
    rules: [],
    integrations: { sonarr: { url: "http://sonarr" } },
    list_proxy: {
      sources: {
        mcu: { type: "tmdb", mode: "collection", list_id: 1 },
        popular: { type: "stevenlu" },
        shows: { type: "trakt", mode: "watchlist" },
      },
    },
  };
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data, secrets: {} },
    "/api/runtime": {},
    "/api/conditions": [],
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/rules";
  await settle();
  [...document.querySelectorAll("button")].find((b) => b.textContent === "New rule").click();
  await settle();
  const adds = [...document.querySelectorAll("button")].filter((b) => b.textContent.includes("Add condition"));
  adds[adds.length - 1].click();
  await settle();
  [...document.querySelectorAll(".picker button")].find((b) => b.textContent.startsWith("is on list")).click();
  await settle();
  const boxes = [...document.querySelectorAll(".sentence label.check")];
  assert.deepEqual(boxes.map((l) => l.textContent), ["shows"]);
  assert.ok(boxes[0].querySelector("input").disabled);
});

test("overview is the landing page and sums up what the rules will do", async (t) => {
  const movie = (id, rule, next_step, size_bytes) => ({
    key: `radarr:movie:${id}`, title: `Movie ${id}`, size_bytes, rule, next_step, evidence: [],
  });
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: {
        rules: [
          { name: "Remove", action: "delete_files", preview: false },
          { name: "Pause", action: "unmonitor", preview: true },
        ],
      },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/preview": {
      rules: [
        { name: "Remove", matches: [movie(1, "Remove", "execute", 2048), movie(2, "Remove", "queue", 1024)] },
        // Movie 1 is already removed by the earlier rule, so it counts once, under delete.
        { name: "Pause", matches: [movie(1, "Pause", "skip", 2048), movie(3, "Pause", "preview", 512)] },
      ],
      summary: { unique_titles: 3, matches: 5, estimated_now_bytes: 2048, estimated_after_grace_bytes: 1024, estimated_in_queue_bytes: 0 },
    },
    "/api/records/Grace queue": {
      items: [{ rule: "Remove", item_key: "radarr:movie:9", title: "Waiting movie", due_at: null, size_bytes: 10 }],
    },
    "/api/records/Exceptions": { items: [] },
    "/api/records/Activity": { items: [] },
  });
  t.after(() => dom.window.close());
  await settle();
  const text = document.body.textContent;
  assert.match(document.querySelector(".figure").textContent, /3\.0 KB reclaimable/);
  assert.match(text, /2\.0 KB ready now · 0 B in the grace queue · 1\.0 KB not queued yet/);
  assert.match(text, /1 of 2 rules is preview only/);
  const cards = [...document.querySelectorAll(".action-card")].map((c) => c.textContent);
  assert.match(cards[0], /Delete files2 titles3\.0 KB freed/);
  assert.match(cards[1], /Unmonitor1 titleNo space freed/);
  assert.match(text, /Waiting movie/);
  assert.match(text, /No rule has acted yet/);
  const count = (label) =>
    [...document.querySelectorAll(".sidebar a")].find((a) => a.textContent.startsWith(label)).querySelector(".nav-count");
  // Counted like the grace queue: per match, not per title.
  assert.match(count("Library").textContent, /^5/);
  assert.match(count("Grace queue").textContent, /^1/);
  assert.equal(count("Exceptions"), null);
  // Opening the library reuses the evaluation instead of running every rule again.
  dom.window.location.hash = "#/library";
  await settle();
  assert.equal(document.querySelectorAll(".media-card").length, 3);
  assert.equal(calls.filter((c) => c.url === "/api/preview").length, 1);
});

test("the Active checkbox previews, confirms and deactivates a rule", async (t) => {
  const rule = { name: "Remove", target: "radarr", action: "delete_files", grace_period: "14d", when: { has_file: true }, preview: true };
  const config = (preview) => ({ revision: "current", data: { rules: [{ ...rule, preview }] }, secrets: {} });
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": config(true),
    "/api/runtime": {},
    "/api/preview": { revision: "current", rules: [{ name: "Remove", matches: [] }], summary: {} },
    "/api/rules/activate": config(false),
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/rules/Remove";
  await settle();
  const active = () => [...document.querySelectorAll(".side-panel .check")].find((l) => l.textContent === "Active").querySelector("input");
  const activations = () => calls.filter((c) => c.url === "/api/rules/activate");
  assert.equal(active().checked, false);
  active().click();
  await settle();
  assert.match(document.body.textContent, /Activate this rule\?/);
  assert.equal(activations().length, 0);
  assert.equal(active().checked, false);
  [...document.querySelectorAll("button")].find((b) => b.textContent === "Activate").click();
  await settle();
  assert.deepEqual(JSON.parse(activations()[0].options.body), { name: "Remove", revision: "current", confirmed: true });
  assert.equal(active().checked, true);
  active().click();
  await settle();
  const patch = calls.filter((c) => c.options.method === "PATCH").at(-1);
  assert.equal(JSON.parse(patch.options.body).patch.rules[0].preview, true);
  assert.equal(active().checked, false);
});

test("saving a change to an active rule asks whether to keep it active", async (t) => {
  const rule = { name: "Remove", target: "radarr", action: "delete_files", grace_period: "14d", when: { has_file: true } };
  const config = (extra) => ({ revision: "current", data: { rules: [{ ...rule, ...extra }] }, secrets: {} });
  const routes = {
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": config({ preview: false }),
    "/api/runtime": {},
    "/api/preview": { revision: "current", rules: [{ name: "Remove", matches: [] }], summary: {} },
    "/api/rules/activate": config({ name: "Remove more", preview: false }),
  };
  const { dom, document, calls, settle } = await render(routes);
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/rules/Remove";
  await settle();
  const button = (text) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === text);
  const activations = () => calls.filter((c) => c.url === "/api/rules/activate");
  // Without changes there is nothing to confirm.
  button("Save").click();
  await settle();
  assert.equal(button("Keep active"), undefined);

  const input = document.querySelector("#rule-name");
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(input, "Remove more");
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await settle();
  routes["/api/config"] = config({ name: "Remove more", preview: true });
  button("Save").click();
  await settle();
  const patch = calls.filter((c) => c.options.method === "PATCH").at(-1);
  assert.equal(JSON.parse(patch.options.body).patch.rules[0].preview, true);
  assert.match(document.body.textContent, /Keep this rule active\?/);
  assert.equal(activations().length, 0);
  button("Keep active").click();
  await settle();
  assert.deepEqual(JSON.parse(activations()[0].options.body), { name: "Remove more", revision: "current", confirmed: true });
  assert.ok([...document.querySelectorAll(".side-panel .check")].find((l) => l.textContent === "Active").querySelector("input").checked);
});

test("schedule settings list every rule and list in plain words with the next run", async (t) => {
  const rule = (name, schedule, extra = {}) => ({ name, target: "radarr", action: "unmonitor", when: { monitored: true }, schedule, ...extra });
  const list = { target: "radarr", sources: ["popular"], schedule: "0 3 * * *" };
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: {
        scheduler: { timezone: "Europe/Amsterdam" },
        rules: [
          rule("Mondays", "30 4 * * 1"),
          rule("Often", "*/15 * * * *", { enabled: false }),
          rule("Hourly", "5 * * * *"),
          rule("Six hourly", "0 */6 * * *"),
          rule("Monthly", "0 6 1 * *"),
          rule("Odd", "*/7 * * * *"),
          rule("Manual"),
        ],
        list_proxy: { sources: { popular: { type: "stevenlu" } }, lists: { movies: list } },
      },
      secrets: {},
    },
    "/api/runtime": { running: false },
    "/api/schedule/next": {
      next: { "30 4 * * 1": ["2031-01-06T03:30:00+00:00", "2031-01-13T03:30:00+00:00", "2031-01-20T03:30:00+00:00"], "*/7 * * * *": null },
    },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/settings/schedule";
  await settle();
  await settle();
  assert.equal(document.querySelector("#timezone").value, "Europe/Amsterdam");
  assert.match(document.body.textContent, /The scheduler is not running/);
  const rows = Object.fromEntries(
    [...document.querySelectorAll(".table-wrap tbody tr")].map((tr) => [
      tr.cells[0].textContent.trim(),
      [...tr.cells].slice(1, 4).map((td) => td.textContent),
    ]),
  );
  assert.equal(rows.Mondays[0], "Rule");
  assert.equal(rows.Mondays[1], "Runs every Monday at 04:30.");
  assert.match(rows.Mondays[2], /2031.*\(in \d+ days\)/);
  assert.equal(rows["Often Paused"][1], "Runs every 15 minutes.");
  assert.equal(rows.Hourly[1], "Runs every hour at minute 5.");
  assert.equal(rows["Six hourly"][1], "Runs every 6 hours.");
  assert.equal(rows.Monthly[1], "Runs on day 1 of every month at 06:00.");
  assert.deepEqual(rows.Odd.slice(1), ["Runs on the cron schedule */7 * * * *.", "Not a valid schedule"]);
  assert.deepEqual(rows.Manual, ["Rule", "No schedule", "—"]);
  assert.deepEqual(rows.movies.slice(0, 2), ["List", "Runs every day at 03:00."]);
  const asked = JSON.parse(calls.findLast((c) => c.url === "/api/schedule/next").options.body);
  assert.equal(asked.timezone, "Europe/Amsterdam");
  assert.equal(asked.schedules.length, 7);
  // Editing a list saves the same patch shape as the list editor.
  document.querySelector('[aria-label="Edit schedule of movies"]').click();
  await settle();
  document
    .querySelector("#schedule-form")
    .dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await settle();
  const saved = calls.findLast((c) => c.url === "/api/config" && c.options.method === "PATCH");
  assert.deepEqual(JSON.parse(saved.options.body).patch, { list_proxy: { lists: { movies: list }, sources: {} } });
  // General keeps only the password form.
  dom.window.location.hash = "#/settings/general";
  await settle();
  assert.equal(document.querySelector("#timezone"), null);
  assert.ok(document.querySelector("#pw-current"));
});

test("activity shows was and now streaming and confirms bringing a title back", async (t) => {
  const row = { rule: "Streaming", action: "delete_files", ok: true, detail: "", size_freed: 0 };
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data: { rules: [{ name: "Streaming" }] }, secrets: {} },
    "/api/runtime": {},
    "/api/records/Activity": {
      items: [
        { ...row, id: 1, title: "Left", at: "2026-01-01T00:00:00Z" },
        { ...row, id: 2, title: "Still", at: "2026-01-01T00:00:00Z" },
        { ...row, id: 3, title: "Mystery", at: "2026-01-01T00:00:00Z" },
        { ...row, id: 4, title: "Removed", action: "delete", item_key: "radarr:movie:4", restore: { rootFolderPath: "/movies" }, at: "2026-01-01T00:00:00Z" },
      ],
    },
    "/api/activity/status": {
      items: [
        { id: 1, was: ["Netflix"], now: [], restorable: true },
        { id: 2, was: ["Netflix"], now: ["Netflix"], restorable: false },
        { id: 3, was: null, now: null, restorable: null },
        { id: 4, was: ["Netflix"], now: [], restorable: true },
      ],
    },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/activity";
  await settle();
  const status = calls.find((c) => c.url === "/api/activity/status");
  assert.deepEqual(JSON.parse(status.options.body), { ids: [1, 2, 3, 4] });
  const [left, still, mystery, removed] = document.querySelectorAll("tbody tr");
  assert.match(left.textContent, /Was on Netflix · no longer streaming/);
  assert.match(still.textContent, /Was on Netflix · now on Netflix/);
  // Unknown is its own state: the amber dashed mark, never "not streaming".
  assert.ok(mystery.querySelector(".mark.unknown"));
  assert.match(mystery.textContent, /Unknown/);
  assert.doesNotMatch(mystery.textContent, /not streaming|no longer/i);
  assert.equal(still.querySelector("button"), null);
  assert.equal(mystery.querySelector("button"), null);

  const loads = () => calls.filter((c) => c.url === "/api/records/Activity").length;
  const before = loads();
  // A title that was removed is added again, and the dialog says where.
  removed.querySelector("button").click();
  await settle();
  assert.match(document.querySelector("dialog").textContent, /Add it to Radarr again in \/movies/);
  [...document.querySelectorAll("dialog button")].find((b) => b.textContent === "Cancel").click();
  await settle();
  left.querySelector("button").click();
  await settle();
  assert.match(document.querySelector("dialog").textContent, /This starts a download/);
  assert.equal(calls.filter((c) => c.url === "/api/activity/restore").length, 0);
  [...document.querySelectorAll("dialog button")]
    .find((b) => b.textContent === "Bring back")
    .click();
  await settle();
  const restore = calls.filter((c) => c.url === "/api/activity/restore");
  assert.equal(restore.length, 1);
  assert.deepEqual(JSON.parse(restore[0].options.body), { id: 1, confirmed: true });
  assert.equal(loads(), before + 1);
  assert.equal(document.querySelector("dialog"), null);
});

test("stats page shows what was freed over time and an empty state without history", async (t) => {
  const routes = {
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data: { rules: [] }, secrets: {} },
    "/api/runtime": {},
    "/api/stats": {
      total: { freed_bytes: 3072, actions: 3 },
      months: [
        { month: "2026-02", freed_bytes: 1024, actions: 1 },
        { month: "2026-03", freed_bytes: 2048, actions: 2 },
      ],
      actions: [
        { action: "delete_files", count: 2, freed_bytes: 3072 },
        { action: "unmonitor", count: 1, freed_bytes: 0 },
      ],
      providers: [{ provider: "Netflix", titles: 2, freed_bytes: 3072 }],
      unattributed: { titles: 1, freed_bytes: 0 },
      rules: [{ rule: "Remove", count: 3, freed_bytes: 3072 }],
    },
  };
  const { dom, document, settle } = await render(routes);
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/stats";
  await settle();
  assert.match(document.querySelector(".figure").textContent, /3\.0 KB freed in total/);
  const bars = [...document.querySelectorAll(".month-chart li")];
  assert.equal(bars[1].title, "March 2026: 2.0 KB, 2 actions");
  assert.equal(bars[0].querySelector(".month-bar span").style.height, "50%");
  assert.match(document.querySelector("table.sr-only").textContent, /February 20261\.0 KB1/);
  const cards = [...document.querySelectorAll(".action-card")].map((c) => c.textContent);
  assert.match(cards[0], /Delete files2 times3\.0 KB freed/);
  assert.match(cards[1], /Unmonitor1 timeNo space freed/);
  const text = document.body.textContent;
  assert.match(text, /Netflix23\.0 KB/);
  assert.match(text, /1 title \(0 B\) had no streaming match recorded and is not attributed/);
  assert.match(text, /Remove33\.0 KB/);

  routes["/api/stats"] = { total: { freed_bytes: 0, actions: 0 }, months: [], actions: [], providers: [], rules: [] };
  [...document.querySelectorAll(".toolbar button")].find((b) => b.textContent === "Refresh").click();
  await settle();
  assert.match(document.body.textContent, /No stats yet/);
  assert.equal(document.querySelector(".figure"), null);
});

test("Run now previews, confirms and runs only active rules", async (t) => {
  const rule = { name: "Remove", target: "radarr", action: "delete_files", grace_period: "14d", when: { has_file: true }, preview: false };
  const match = (id, next_step, extra = {}) => ({ key: `radarr:movie:${id}`, title: `Movie ${id}`, size_bytes: 1024, rule: "Remove", next_step, ...extra });
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": {
      revision: "current",
      data: { rules: [rule, { ...rule, name: "Draft", preview: true }, { ...rule, name: "Paused", enabled: false }] },
      secrets: {},
    },
    "/api/runtime": {},
    "/api/preview": {
      revision: "current",
      rules: [
        {
          name: "Remove",
          matches: [match(1, "execute"), match(2, "queue"), match(3, "queue"), match(4, "wait"), match(5, "protected"), match(6, "wait", { matched: false })],
        },
      ],
      summary: {},
    },
    "/api/rules/run": { executed: 1, queued: 2, failed: 0, warnings: 0 },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/rules";
  await settle();
  const buttons = () => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Run now");
  const runs = () => calls.filter((c) => c.url === "/api/rules/run");
  assert.deepEqual(buttons().map((b) => b.disabled), [false, true, true]);
  buttons()[0].click();
  await settle();
  const dialog = document.querySelector("dialog");
  assert.match(dialog.textContent, /Run “Remove” now\?/);
  assert.match(dialog.textContent, /Delete files now: 1 title · 1\.0 KB/);
  assert.match(dialog.textContent, /Enter the grace queue: 2 titles/);
  assert.match(dialog.textContent, /Keep waiting in the grace queue: 1 title/);
  assert.equal(runs().length, 0);
  dialog.querySelector("button.danger").click();
  await settle();
  assert.deepEqual(JSON.parse(runs()[0].options.body), { name: "Remove", revision: "current", confirmed: true });
  assert.equal(document.querySelector("dialog"), null);
  assert.match(document.body.textContent, /“Remove” ran: 1 done, 2 added to the grace queue\./);

  // The editor offers it too, but never for unsaved edits.
  dom.window.location.hash = "#/rules/Remove";
  await settle();
  assert.equal(buttons()[0].disabled, false);
  document.querySelector("#rule-form [role=radio][aria-checked=false]").click();
  await settle();
  assert.equal(buttons()[0].disabled, true);
  assert.match(document.body.textContent, /Save your changes before running this rule/);
});

test("Grace queue acts now on selected titles after confirmation", async (t) => {
  const rule = { name: "Remove", target: "radarr", action: "delete_files", grace_period: "14d", when: { has_file: true }, preview: false };
  const row = (id, name = "Remove") => ({ rule: name, item_key: `radarr:movie:${id}`, title: `Movie ${id}`, size_bytes: 1024, due_at: "2099-01-01T00:00:00Z" });
  const routes = {
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data: { rules: [rule, { ...rule, name: "Paused", enabled: false }] }, secrets: {} },
    "/api/runtime": {},
    "/api/records/Grace%20queue": { items: [row(1), row(2), row(3), row(4, "Paused")] },
    "/api/records/Grace queue": { items: [] },
    "/api/records/Exceptions": { items: [] },
    "/api/queue/posters": { posters: { "radarr:movie:1": "https://image.tmdb.org/t/p/original/a.jpg" } },
    "/api/queue/run": { executed: 1, failed: 0, dropped: 1, unknown: 0, warnings: 0 },
  };
  const { dom, document, calls, settle } = await render(routes);
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/queue";
  await settle();
  const boxes = () => [...document.querySelectorAll("tbody input[type=checkbox]")];
  const runs = () => calls.filter((c) => c.url === "/api/queue/run");
  const act = () => document.querySelector(".select-bar button.danger");
  assert.deepEqual(boxes().map((b) => b.disabled), [false, false, false, true]);
  assert.equal(act(), null);
  const reasons = () => document.body.textContent.match(/Cannot be selected\. This rule is paused/g)?.length;
  assert.equal(reasons(), 1);
  const show = (label) => [...document.querySelectorAll("button.tool")].find((b) => b.textContent === label).click();
  show("Posters");
  await settle();
  const cards = () => [...document.querySelectorAll(".queue-card")];
  assert.deepEqual(cards().map((c) => c.querySelector("img")?.getAttribute("src")), ["https://image.tmdb.org/t/p/w342/a.jpg", undefined, undefined, undefined]);
  assert.equal(reasons(), 1);
  cards()[0].querySelector("label").click();
  cards()[3].querySelector("label").click();
  await settle();
  assert.match(document.querySelector(".select-bar").textContent, /1 selected/);
  assert.equal(dom.window.localStorage.getItem("excludarr.queueView"), "posters");
  // The selection survives switching the view.
  show("Table");
  await settle();
  assert.deepEqual(boxes().map((b) => b.checked), [true, false, false, false]);
  document.querySelector("thead input").click();
  await settle();
  assert.deepEqual(boxes().map((b) => b.checked), [true, true, true, false]);
  boxes()[1].click();
  await settle();
  assert.match(document.querySelector(".select-bar").textContent, /2 selected · 2\.0 KB/);
  act().click();
  await settle();
  const dialog = document.querySelector("dialog");
  assert.match(dialog.textContent, /Act on 2 titles now\?/);
  assert.match(dialog.textContent, /Delete files: 2 titles · 2\.0 KB/);
  assert.match(dialog.textContent, /Movie 1, Movie 3/);
  assert.equal(runs().length, 0);
  routes["/api/records/Grace%20queue"] = { items: [row(2), row(4, "Paused")] };
  dialog.querySelector("button.danger").click();
  await settle();
  assert.deepEqual(JSON.parse(runs()[0].options.body), {
    items: [1, 3].map((id) => ({ rule: "Remove", item_key: `radarr:movie:${id}` })),
    revision: "current",
    confirmed: true,
  });
  assert.equal(document.querySelector("dialog"), null);
  assert.equal(document.querySelector(".select-bar"), null);
  assert.match(document.body.textContent, /Queue: 1 done, 1 no longer matched and left the queue\./);
  assert.equal(boxes().length, 2);
});

test("searching the grace queue narrows it and keeps earlier selections", async (t) => {
  const rule = { name: "Remove", target: "radarr", action: "delete_files", when: { has_file: true }, preview: false };
  const row = (id, title) => ({ rule: "Remove", item_key: `radarr:movie:${id}`, title, size_bytes: 1024, due_at: "2099-01-01T00:00:00Z" });
  const { dom, document, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data: { rules: [rule] }, secrets: {} },
    "/api/runtime": {},
    "/api/records/Grace%20queue": { items: [row(1, "Alpha"), row(2, "Bravo"), row(3, "Alphabet")] },
    "/api/records/Grace queue": { items: [] },
    "/api/records/Exceptions": { items: [] },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/queue";
  await settle();
  const search = async (text) => {
    const input = document.querySelector("input[type=search]");
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(input, text);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    await settle();
  };
  const boxes = () => [...document.querySelectorAll("tbody input[type=checkbox]")];
  const bar = () => document.querySelector(".select-bar").textContent;
  await search("bravo");
  assert.equal(boxes().length, 1);
  boxes()[0].click();
  await settle();
  await search(" ALPHA ");
  assert.equal(boxes().length, 2);
  // Select all adds only what is shown, and unselecting it leaves Bravo selected.
  document.querySelector("thead input").click();
  await settle();
  assert.match(bar(), /3 selected/);
  document.querySelector("thead input").click();
  await settle();
  assert.match(bar(), /1 selected/);
  await search("remove");
  assert.deepEqual(boxes().map((b) => b.checked), [false, true, false]);
  await search("zzz");
  assert.match(document.body.textContent, /Nothing found for “zzz”/);
});

test("only the Seerr connection offers the CSRF token option and saves it", async (t) => {
  const seerr = { url: "http://seerr:5055" };
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data: { rules: [], integrations: { seerr } }, secrets: {} },
    "/api/runtime": {},
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/settings/connections";
  await settle();
  const open = async (label) => {
    [...document.querySelectorAll("button.service")].find((b) => b.textContent.startsWith(label)).click();
    await settle();
    return [...document.querySelectorAll("dialog label.check")].find((l) => l.textContent.includes("CSRF token"))?.querySelector("input");
  };
  assert.equal(await open("Radarr"), undefined);
  const box = await open("Seerr");
  assert.equal(box.checked, false);
  box.click();
  await settle();
  document.querySelector("dialog button[type=submit]").click();
  await settle();
  const saved = calls.find((c) => c.options?.method === "PATCH");
  assert.deepEqual(JSON.parse(saved.options.body).patch, { integrations: { seerr: { ...seerr, csrf: true } } });
});

test("Logs page shows new lines first, filters problems and pauses", async (t) => {
  const line = (id, level, message) => ({ id, level, message, at: "2026-12-26T03:00:00Z" });
  const { dom, document, calls, settle } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf" },
    "/api/config": { revision: "current", data: { rules: [] }, secrets: {} },
    "/api/runtime": {},
    "/api/logs?after=0": { items: [line(1, "INFO", "Rule Movies started"), line(2, "ERROR", "Run failed")] },
    "/api/logs?after=2": { items: [line(3, "INFO", "Rule Movies finished")] },
    "/api/logs?after=3": { items: [] },
  });
  t.after(() => dom.window.close());
  dom.window.location.hash = "#/logs";
  await settle();
  const messages = () => [...document.querySelectorAll(".log tbody td:last-child")].map((c) => c.textContent);
  const button = (label) => [...document.querySelectorAll("button")].find((b) => b.textContent === label);
  assert.deepEqual(messages(), ["Run failed", "Rule Movies started"]);
  button("Warnings and errors").click();
  await settle();
  assert.deepEqual(messages(), ["Run failed"]);
  button("Everything").click();
  button("Pause").click();
  await settle();
  const polls = () => calls.filter((c) => c.url.startsWith("/api/logs")).length;
  assert.equal(polls(), 1);
  button("Resume").click();
  await settle();
  assert.equal(polls(), 2);
  assert.deepEqual(messages(), ["Rule Movies finished", "Run failed", "Rule Movies started"]);
});

test("the menu shows the running version", async (t) => {
  const { dom, document } = await render({
    "/api/auth/status": { authenticated: true, csrf: "test-csrf", version: "1.2.3" },
    "/api/config": { revision: "current", data: { rules: [] }, secrets: {} },
    "/api/runtime": {},
  });
  t.after(() => dom.window.close());
  assert.equal(document.querySelector(".sidebar .version").textContent, "Version 1.2.3");
});
