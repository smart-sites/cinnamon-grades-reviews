// Tests for lib/grades.js with a mocked HTTP transport. No network, no key.
//   npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SOURCE = fs.readFileSync(path.join(ROOT, "lib", "grades.js"), "utf8");

// Load the module the way Cinnamon's importer sees it: top-level var/function.
function load() {
  const context = vm.createContext({});
  vm.runInContext(SOURCE, context, { filename: "grades.js" });
  return context;
}

const g = load();
const KEY = "gk_live_test_key_000";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-12-28T12:00:00Z");

const COMPANIES = [
  { uuid: A, name: "Bright Smile Dental", location_nickname: "Downtown" },
  { uuid: B, name: "Quick Fix Plumbing", location_nickname: null },
];
const STATS = {
  [A]: { total: 120, average_rating: 4.8 },
  [B]: { total: 30, average_rating: 4.0 },
};
const UNANSWERED = { [A]: 3, [B]: 1 };
const REVIEWS = {
  [A]: [
    { rating: 5, author: "Jane D.", site_name: "Google", text: "Great team,\nright on time.", needs_reply: true,
      published_at: "2026-12-28T10:00:00Z", external_url: "https://maps.google.com/?cid=1" },
    { rating: 4, author: "Marcus T.", site_name: "Facebook", text: "Friendly front desk.", needs_reply: false,
      published_at: "2026-12-20T10:00:00Z", external_url: "javascript:alert(1)" },
  ],
  [B]: [
    { rating: null, recommendation: "positive", author: "Sam", source_name: "Facebook", text: null,
      text_notice: "Text not available.", published_at: "2026-12-27T12:00:00Z", external_url: "https://facebook.com/x" },
  ],
};

// Mock transport: answers like the Grades.com API, records every request.
function fakeTransport(overrides = {}) {
  const calls = [];
  return {
    calls,
    get(url, headers, done) {
      calls.push({ url, headers });
      const u = new URL(url);
      const p = u.pathname.replace(/^\/api\/v1/, "");
      const reply = (status, body, retry) => Promise.resolve().then(() => done(status, typeof body === "string" ? body : JSON.stringify(body), retry || null));
      for (const [pattern, answer] of Object.entries(overrides)) {
        if (p.endsWith(pattern) || (pattern.includes("?") && (p + u.search).endsWith(pattern))) {
          return reply(answer.status, answer.body ?? {}, answer.retry);
        }
      }
      if (headers.Authorization !== "Bearer " + KEY) return reply(401, { title: "Unauthenticated" });
      if (p === "/companies") return reply(200, { data: COMPANIES, meta: { has_more: false } });
      const m = p.match(/^\/companies\/([^/]+)\/(stats|reviews)$/);
      if (!m) return reply(404, {});
      const id = decodeURIComponent(m[1]);
      if (m[2] === "stats") return reply(200, { data: STATS[id] });
      if (u.searchParams.get("needs_reply") === "true") {
        return reply(200, { data: [], meta: { total: UNANSWERED[id] } });
      }
      const limit = Number(u.searchParams.get("limit"));
      return reply(200, { data: (REVIEWS[id] || []).slice(0, limit) });
    },
    close() {},
  };
}

function run(transport, options) {
  // JSON round trip: the vm context has its own Array prototype.
  return new Promise((resolve) => g.fetchSummary(transport, { apiKey: KEY, now: NOW, base: "https://app.grades.com/api/v1", ...options }, (s) => resolve(JSON.parse(JSON.stringify(s)))));
}

test("no key: setup state, no requests", async () => {
  const t = fakeTransport();
  const s = await run(t, { apiKey: "  " });
  assert.equal(s.state, "setup");
  assert.equal(t.calls.length, 0);
});

test("all businesses combined: weighted rating, totals, newest reviews first", async () => {
  const t = fakeTransport();
  const s = await run(t, { reviewCount: 3 });
  assert.equal(s.state, "ok");
  assert.equal(s.name, "2 businesses");
  assert.equal(s.total, 150);
  assert.equal(s.unanswered, 4);
  assert.equal(g.formatRating(s.rating), "4.6"); // (4.8*120 + 4.0*30) / 150 = 4.64
  assert.deepEqual(s.reviews.map((r) => r.author), ["Jane D.", "Sam", "Marcus T."]);
  assert.equal(s.reviews[0].text, "Great team, right on time.");
  assert.equal(s.reviews[0].when, "2h ago");
  assert.equal(s.reviews[0].needsReply, true);
  assert.equal(s.reviews[1].lead, "Recommends");
  assert.equal(s.reviews[1].text, "Text not available.");
  assert.equal(s.reviews[2].link, g.DASHBOARD_URL, "non-https links fall back to the dashboard");
  assert.deepEqual(s.errors, []);
});

test("requests: GET only, bearer key, the documented endpoints", async () => {
  const t = fakeTransport();
  await run(t, { reviewCount: 2, business: "quick fix" });
  const urls = t.calls.map((c) => c.url.replace("https://app.grades.com/api/v1", ""));
  assert.deepEqual(urls.sort(), [
    "/companies/" + B + "/reviews?limit=2",
    "/companies/" + B + "/reviews?needs_reply=true&limit=1&include_total_quantity=true",
    "/companies/" + B + "/stats",
    "/companies?limit=100",
  ]);
  for (const c of t.calls) {
    assert.equal(c.headers.Authorization, "Bearer " + KEY);
    assert.equal(c.headers.Accept, "application/json");
  }
});

test("applet mode (0 reviews) skips the review list request", async () => {
  const t = fakeTransport();
  const s = await run(t, { reviewCount: 0 });
  assert.equal(s.state, "ok");
  assert.equal(t.calls.filter((c) => /reviews\?limit=/.test(c.url)).length, 0);
  assert.equal(g.panelLabel(s), "4.6 \u00b7 4 to reply");
});

test("business setting: by ID, by name, no match", async () => {
  let s = await run(fakeTransport(), { business: A, reviewCount: 1 });
  assert.equal(s.name, "Bright Smile Dental (Downtown)");
  assert.equal(s.total, 120);
  s = await run(fakeTransport(), { business: "Bright Smile Dental", reviewCount: 0 });
  assert.equal(s.unanswered, 3);
  s = await run(fakeTransport(), { business: "Nope Inc" });
  assert.equal(s.state, "error");
  assert.match(s.message, /No business matches "Nope Inc"/);
});

test("401: key not accepted, stops the refresh", async () => {
  const s = await run(fakeTransport(), { apiKey: "gk_live_wrong" });
  assert.equal(s.state, "error");
  assert.equal(s.message, "The API key was not accepted.");
  assert.ok(!s.message.includes("gk_live_wrong"), "the key is never echoed");
});

test("429 with Retry-After", async () => {
  const s = await run(fakeTransport({ "/companies": { status: 429, retry: "30" } }));
  assert.equal(s.message, "Too many requests. Try again in 30 seconds.");
});

test("network failure", async () => {
  const s = await run(fakeTransport({ "/companies": { status: 0, body: "" } }));
  assert.equal(s.message, "Could not reach Grades.com. Check the connection.");
});

test("redirects are refused", async () => {
  const s = await run(fakeTransport({ "/companies": { status: 302, body: "" } }));
  assert.match(s.message, /redirect/);
});

test("one business fails (403): the other still shows, with the reason", async () => {
  const s = await run(fakeTransport({ [B + "/stats"]: { status: 403, body: { detail: "Missing scope reviews:read" } } }), { reviewCount: 0 });
  assert.equal(s.state, "ok");
  assert.equal(s.total, 120);
  assert.equal(s.unanswered, 3);
  assert.deepEqual(s.errors, ["Quick Fix Plumbing: Missing scope reviews:read"]);
});

test("every business fails: error state", async () => {
  const s = await run(fakeTransport({ "/stats": { status: 500 } }), { reviewCount: 0 });
  assert.equal(s.state, "error");
  assert.equal(s.message, "Grades.com had a problem (HTTP 500).");
});

test("unreadable JSON", async () => {
  const s = await run(fakeTransport({ "/companies": { status: 200, body: "<html>" } }));
  assert.equal(s.state, "error");
  assert.match(s.message, /could not be read/);
});

test("no businesses on the key", async () => {
  const s = await run(fakeTransport({ "/companies": { status: 200, body: { data: [] } } }));
  assert.equal(s.state, "empty");
  assert.equal(g.panelLabel(s), "Grades.com");
});

test("callback runs exactly once even when several requests fail", async () => {
  let count = 0;
  const t = fakeTransport({ "/stats": { status: 401 }, "/reviews?needs_reply=true&limit=1&include_total_quantity=true": { status: 401 } });
  await new Promise((resolve) => {
    g.fetchSummary(t, { apiKey: KEY, reviewCount: 0 }, () => { count++; });
    setTimeout(resolve, 20);
  });
  assert.equal(count, 1);
});

test("businesses capped at MAX_BUSINESSES, invalid IDs skipped", () => {
  const many = Array.from({ length: 15 }, (_, i) => ({ uuid: "aaaaaaaa-0000-4000-8000-" + String(i).padStart(12, "0"), name: "B" + i }));
  many.push({ uuid: "../etc", name: "Bad" });
  assert.equal(g.chooseBusinesses(many, "").length, g.MAX_BUSINESSES);
  assert.equal(g.chooseBusinesses(many, "bad").length, 0);
});

test("formatting helpers", () => {
  assert.equal(g.formatRating(null), "-");
  assert.equal(g.formatRating(4.666), "4.7");
  assert.equal(g.formatCount(1234567), "1,234,567");
  assert.equal(g.formatCount(undefined), "0");
  assert.equal(g.starString(4.4), "\u2605\u2605\u2605\u2605\u2606");
  assert.equal(g.starString(9), "\u2605\u2605\u2605\u2605\u2605");
  assert.equal(g.timeAgo("2026-12-28T11:59:30Z", NOW), "1m ago");
  assert.equal(g.timeAgo("2026-12-20T12:00:00Z", NOW), "8d ago");
  assert.equal(g.timeAgo("2026-03-04T12:00:00Z", NOW), "Mar 4, 2026");
  assert.equal(g.timeAgo("not a date", NOW), "");
  assert.equal(g.cleanText("a\u202eb\u0000c   d", 0), "a b c d");
  assert.equal(g.cleanText("x".repeat(30), 10), "xxxxxxxxx\u2026");
  assert.equal(g.panelLabel({ state: "ok", rating: 5, unanswered: 0 }), "5.0");
});

test("both spices ship an identical copy of lib/grades.js", () => {
  for (const uuid of ["grades-reviews@mikemelen", "grades-reviews-applet@mikemelen"]) {
    const copy = fs.readFileSync(path.join(ROOT, uuid, "files", uuid, "grades.js"), "utf8");
    assert.equal(copy, SOURCE, uuid + ": run node tools/sync.mjs");
  }
});

// A fake libsoup, so soupTransport() can be checked for both major versions.
function fakeSoup(major, answer) {
  const log = { flags: [], headers: [], aborted: false, cancelled: false, sessionProps: null };
  const headerBag = (h) => ({ get_one: (n) => (h || {})[n] ?? null });
  class Message {
    constructor(url) { this.url = url; this.request_headers = { append: (n, v) => log.headers.push([n, v]) }; }
    static new(method, url) { log.method = method; log.url = url; return /^https?:/.test(url) ? new Message(url) : null; }
    set_flags(f) { log.flags.push(f); }
    get_status() { return answer.status; }
    get_response_headers() { return headerBag(answer.headers); }
  }
  class Session {
    constructor(props) { log.sessionProps = props; }
    queue_message(msg, cb) {
      msg.status_code = answer.status; msg.response_body = { data: answer.body }; msg.response_headers = headerBag(answer.headers);
      Promise.resolve().then(() => cb(this, msg));
    }
    send_and_read_async(msg, prio, cancellable, cb) { Promise.resolve().then(() => cb(this, "result")); }
    send_and_read_finish() {
      if (answer.throws) throw new Error("network");
      return { get_data: () => new TextEncoder().encode(answer.body) };
    }
    abort() { log.aborted = true; }
  }
  const Soup = { MAJOR_VERSION: major, Session, Message, MessageFlags: { NO_REDIRECT: 2 } };
  const gi = { Soup, GLib: { PRIORITY_DEFAULT: 0 }, Gio: { Cancellable: class { cancel() { log.cancelled = true; } } } };
  return { log, imports: { gi } };
}

for (const major of [2, 3]) {
  test("soupTransport, libsoup " + major + ": GET, headers, no redirects, status and body", async () => {
    const soup = fakeSoup(major, { status: 200, body: '{"ok":true}', headers: { "Retry-After": "5" } });
    const context = vm.createContext({ imports: soup.imports, TextDecoder });
    vm.runInContext(SOURCE, context);
    const t = context.soupTransport("test-agent/1");
    const [status, body, retry] = await new Promise((resolve) => t.get("https://app.grades.com/api/v1/companies", { Authorization: "Bearer x" }, (...a) => resolve(a)));
    assert.equal(status, 200);
    assert.equal(body, '{"ok":true}');
    assert.equal(retry, "5");
    assert.equal(soup.log.method, "GET");
    assert.deepEqual(soup.log.flags, [2]);
    assert.deepEqual(JSON.parse(JSON.stringify(soup.log.headers)), [["Authorization", "Bearer x"]]);
    assert.equal(soup.log.sessionProps.user_agent, "test-agent/1");
    assert.equal(soup.log.sessionProps.timeout, 20);
    t.close();
    assert.ok(soup.log.aborted && soup.log.cancelled);
  });

  test("soupTransport, libsoup " + major + ": no callback after close()", async () => {
    const soup = fakeSoup(major, { status: 200, body: "{}" });
    const context = vm.createContext({ imports: soup.imports, TextDecoder });
    vm.runInContext(SOURCE, context);
    const t = context.soupTransport("x");
    let called = false;
    t.get("https://app.grades.com/api/v1/companies", {}, () => { called = true; });
    t.close();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(called, false);
  });
}

test("soupTransport, libsoup 2: transport errors (status < 100) become 0", async () => {
  const soup = fakeSoup(2, { status: 7, body: null });
  const context = vm.createContext({ imports: soup.imports });
  vm.runInContext(SOURCE, context);
  const status = await new Promise((resolve) => context.soupTransport("x").get("https://app.grades.com/x", {}, (s) => resolve(s)));
  assert.equal(status, 0);
});

test("soupTransport, libsoup 3: a failed send becomes status 0", async () => {
  const soup = fakeSoup(3, { status: 0, throws: true });
  const context = vm.createContext({ imports: soup.imports, TextDecoder });
  vm.runInContext(SOURCE, context);
  const status = await new Promise((resolve) => context.soupTransport("x").get("https://app.grades.com/x", {}, (s) => resolve(s)));
  assert.equal(status, 0);
});
