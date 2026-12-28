// Structure checks that mirror the Cinnamon Spices validate-spice script, plus
// a few of the review rules (no sync I/O, no module.exports, timers removed).
//   npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SPICES = [
  { uuid: "grades-reviews@mikemelen", type: "desklet", removed: "on_desklet_removed" },
  { uuid: "grades-reviews-applet@mikemelen", type: "applet", removed: "on_applet_removed_from_panel" },
];

function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.toString("ascii", 1, 4), "PNG", file + " is not a PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

for (const { uuid, type, removed } of SPICES) {
  const dir = path.join(ROOT, uuid);
  const files = path.join(dir, "files", uuid);

  test(uuid + ": validate-spice layout", () => {
    for (const f of ["info.json", "screenshot.png", "README.md", `files/${uuid}/metadata.json`, `files/${uuid}/icon.png`, `files/${uuid}/${type}.js`]) {
      assert.ok(fs.existsSync(path.join(dir, f)), "missing " + f);
    }
    assert.deepEqual(fs.readdirSync(path.join(dir, "files")), [uuid], "files/ holds only the UUID folder");
    assert.ok(!fs.existsSync(path.join(dir, "icon.png")), "icon.png is forbidden at the top level");
    for (const f of fs.readdirSync(dir)) assert.ok(!/\.pot?$/.test(f), "no translation files at the top level");
    const [w, h] = pngSize(path.join(files, "icon.png"));
    assert.equal(w, h, "icon.png must be square");
    pngSize(path.join(dir, "screenshot.png"));
  });

  test(uuid + ": info.json and metadata.json", () => {
    const info = JSON.parse(fs.readFileSync(path.join(dir, "info.json"), "utf8"));
    assert.equal(info.author, "mikemelen");
    const meta = JSON.parse(fs.readFileSync(path.join(files, "metadata.json"), "utf8"));
    assert.equal(meta.uuid, uuid);
    for (const field of ["name", "description"]) assert.ok(meta[field], "missing " + field);
    for (const field of ["icon", "dangerous", "last-edited"]) assert.ok(!(field in meta), "forbidden " + field);
    for (const [field, value] of Object.entries(meta)) {
      assert.ok(/^[\x00-\x7f]*$/.test(String(value)), "non-ASCII in metadata " + field);
    }
  });

  test(uuid + ": settings-schema.json", () => {
    const schema = JSON.parse(fs.readFileSync(path.join(files, "settings-schema.json"), "utf8"));
    for (const key of ["api-key", "business", "refresh-minutes"]) assert.ok(schema[key], "missing setting " + key);
    assert.equal(schema["api-key"].default, "", "no key ships with the spice");
    assert.ok(schema["refresh-minutes"].min >= 5, "refresh at most every 5 minutes");
  });

  test(uuid + ": JavaScript follows the review rules", () => {
    for (const name of fs.readdirSync(files).filter((f) => f.endsWith(".js"))) {
      const code = fs.readFileSync(path.join(files, name), "utf8");
      new vm.Script(code, { filename: name }); // parses
      assert.ok(!/\bmodule\.exports\b|\bexports\.\w+\s*=/.test(code), name + ": no module.exports");
      assert.ok(!/\bLang\.bind\s*\(|__dirname|__filename|__meta\b/.test(code), name + ": no deprecated helpers");
      assert.ok(!/\.send_message\s*\(|_sync\s*\(|\.load_contents\s*\((?!.*async)|spawn_command_line/.test(code), name + ": no synchronous I/O");
      assert.ok(!/screensaver|authClient/i.test(code), name + ": no lock screen access");
      const requires = code.match(/\brequire\s*\(/g) || [];
      assert.ok(requires.length <= 1, name + ": require() only as the pre-6.8 fallback");
      if (requires.length) assert.match(code, /if \(Extension\.getCurrentExtension\)/);
      assert.ok(!/console\.log|global\.log\([^)]*apiKey/.test(code), name + ": the key is never logged");
      const urls = (code.match(/https?:\/\/[^\s"'`)]+/g) || []).filter((u) => !u.startsWith("https://my.grades.com") && !u.startsWith("https://app.grades.com"));
      assert.deepEqual(urls, [], name + ": no other hosts");
    }
    const main = fs.readFileSync(path.join(files, type + ".js"), "utf8");
    assert.match(main, new RegExp(removed + "\\(\\) \\{[\\s\\S]*GLib\\.source_remove\\(this\\.timerId\\)[\\s\\S]*transport\\.close\\(\\)[\\s\\S]*settings\\.finalize\\(\\)"));
    assert.match(main, /return GLib\.SOURCE_CONTINUE;/);
    assert.match(main, /^function main\(/m);
  });
}
