// Copies lib/grades.js into both spices. Run after editing lib/grades.js:
//   node tools/sync.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const SPICES = ["grades-reviews@mikemelen", "grades-reviews-applet@mikemelen"];

const source = fs.readFileSync(path.join(ROOT, "lib", "grades.js"));
for (const uuid of SPICES) {
  const target = path.join(ROOT, uuid, "files", uuid, "grades.js");
  fs.writeFileSync(target, source);
  console.log("wrote " + path.relative(ROOT, target));
}
