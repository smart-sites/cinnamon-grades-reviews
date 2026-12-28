// Draws the SAMPLE screenshots from the real lib/grades.js output with sample
// data and a mocked transport. These are drawings in headless Chrome, styled
// after the spices' stylesheet; they are not captures of Cinnamon.
//
//   node tools/draw-samples.mjs [path-to-chrome]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = process.argv[2] || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const g = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(ROOT, "lib", "grades.js"), "utf8"), g);

const NOW = Date.now();
const ago = (h) => new Date(NOW - h * 3600e3).toISOString();
const A = "11111111-1111-4111-8111-111111111111";
const sample = {
  "/companies": { data: [{ uuid: A, name: "Bright Smile Dental", location_nickname: "Downtown" }] },
  "/stats": { data: { total: 1284, average_rating: 4.8 } },
  needs: { data: [], meta: { total: 3 } },
  list: {
    data: [
      { rating: 5, author: "Jane D.", site_name: "Google", needs_reply: true, published_at: ago(2),
        text: "The whole team made my cleaning painless and ran right on time." },
      { rating: 4, author: "Marcus T.", site_name: "Facebook", needs_reply: false, published_at: ago(26),
        text: "Friendly front desk, easy parking, short wait." },
      { rating: 5, author: "Priya S.", site_name: "Google", needs_reply: true, published_at: ago(80),
        text: "Clear pricing before anything started. Booked my next visit already." },
    ],
  },
};
const transport = {
  get(url, headers, done) {
    const u = new URL(url);
    let body;
    if (u.pathname.endsWith("/companies")) body = sample["/companies"];
    else if (u.pathname.endsWith("/stats")) body = sample["/stats"];
    else if (u.searchParams.get("needs_reply")) body = sample.needs;
    else body = sample.list;
    setTimeout(() => done(200, JSON.stringify(body), null), 0);
  },
  close() {},
};
const summary = (count) => new Promise((resolve) => g.fetchSummary(transport, { apiKey: "sample", reviewCount: count, now: NOW }, resolve));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const css = fs.readFileSync(path.join(ROOT, "grades-reviews@mikemelen", "files", "grades-reviews@mikemelen", "stylesheet.css"), "utf8")
  .replace(/spacing:\s*(\d+)px;/g, "gap: $1px;");
const page = (body, w, h) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;font-family:Ubuntu,"Noto Sans","Segoe UI",sans-serif;font-size:14px}
body{background:linear-gradient(135deg,#2f4f3a,#5d7f5a 45%,#a9b98a)}
${css}
.grades-desklet,.grades-reviews,.grades-review,.grades-footer{display:flex}
.grades-desklet,.grades-reviews,.grades-review{flex-direction:column}
.grades-open{display:inline-block}
.sample{position:absolute;left:10px;top:8px;background:rgba(0,0,0,.55);color:#fff;font-size:12px;padding:3px 8px;border-radius:4px;letter-spacing:.05em}
</style></head><body>${body}<div class="sample">SAMPLE: drawn preview with sample data</div></body></html>`;

function shoot(html, w, h, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cin-grades-"));
  const file = path.join(tmp, "page.html");
  fs.writeFileSync(file, html);
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--window-size=${w},${h}`,
    "--screenshot=" + out, "file:///" + file.replace(/\\/g, "/")], { stdio: "ignore" });
  console.log("wrote " + path.relative(ROOT, out));
}

// Desklet
const d = await summary(3);
const reviews = d.reviews.map((r) => `<div class="grades-review-button"><div class="grades-review">
  <div class="grades-review-head">${esc(r.lead + "  " + r.author + " \u00b7 " + r.site + " \u00b7 " + r.when)}</div>
  ${r.needsReply ? '<div class="grades-review-flag">Needs a reply</div>' : ""}
  <div class="grades-review-text">${esc(r.text)}</div></div></div>`).join("");
const desklet = `<div style="position:absolute;left:40px;top:36px"><div class="grades-desklet" style="width:320px">
  <div class="grades-name">${esc(d.name)}</div>
  <div class="grades-rating">${esc(g.starString(d.rating) + " " + g.formatRating(d.rating) + " from " + g.formatCount(d.total) + " reviews")}</div>
  <div class="grades-reply grades-reply-open">${esc(g.formatCount(d.unanswered) + " reviews need a reply")}</div>
  <div class="grades-reviews">${reviews}</div>
  <div class="grades-footer"><span class="grades-open">Open Grades.com</span><span class="grades-updated">Updated ${esc(new Date(NOW).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }))}</span></div>
</div></div>`;
fs.mkdirSync(path.join(ROOT, "docs"), { recursive: true });
const deskletOut = path.join(ROOT, "docs", "desklet-sample.png");
shoot(page(desklet, 400, 470), 400, 470, deskletOut);

// Applet: a panel strip with the label and its tooltip
const a = await summary(0);
const star = '<svg width="16" height="16" viewBox="0 0 24 24"><path fill="#fff" d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/></svg>';
const tooltip = [a.name, g.formatRating(a.rating) + " from " + g.formatCount(a.total) + " reviews", g.formatCount(a.unanswered) + " reviews need a reply", "Click to open Grades.com."];
const applet = `<div style="position:absolute;left:0;right:0;bottom:0;height:40px;background:#2b2b2b;border-top:1px solid #444;display:flex;align-items:center;justify-content:flex-end;gap:18px;padding:0 14px;color:#eee">
  <span style="opacity:.7">\u25A6</span>
  <span style="display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.12);padding:6px 10px;border-radius:4px">${star}<span>${esc(g.panelLabel(a))}</span></span>
  <span style="opacity:.8">10:42</span></div>
  <div style="position:absolute;right:40px;bottom:52px;background:#1f1f1f;color:#eee;border:1px solid #555;border-radius:6px;padding:8px 12px;line-height:1.5;font-size:13px">${tooltip.map(esc).join("<br>")}</div>`;
const appletOut = path.join(ROOT, "docs", "applet-sample.png");
shoot(page(applet, 520, 220), 520, 220, appletOut);

fs.copyFileSync(deskletOut, path.join(ROOT, "grades-reviews@mikemelen", "screenshot.png"));
fs.copyFileSync(appletOut, path.join(ROOT, "grades-reviews-applet@mikemelen", "screenshot.png"));
console.log("copied to each spice as screenshot.png");
