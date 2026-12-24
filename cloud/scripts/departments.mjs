/* ==================================================================
   departments.mjs - Copies the department ids (electronics, fashion, ...) from the store's own
   list CATS in public/js/core/data.js into cloud/src/departments.js, so there is only one list
   to edit. The online server accepts new products only in these departments.

   It runs by itself before "npm run dev" and "npm run deploy" (see "build" in wrangler.jsonc).
   By hand:  node scripts/departments.mjs        (from the cloud folder)
   ================================================================== */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DATA_JS = fileURLToPath(new URL("../../public/js/core/data.js", import.meta.url));
export const OUT_JS = fileURLToPath(new URL("../src/departments.js", import.meta.url));

/** The ids in "const CATS = [ { id: "electronics", ... }, ... ];" (the same reading as backend/.../Departments.java) */
export function readDepartments(dataJs) {
  const list = /const CATS = \[(.*?)\];/s.exec(dataJs);
  if (!list) throw new Error("No department list (const CATS = [...]) in public/js/core/data.js");
  const ids = [...list[1].matchAll(/\{\s*id:\s*"([^"]+)"/g)].map(m => m[1]);
  if (!ids.length) throw new Error("The department list in public/js/core/data.js is empty");
  return ids;
}

/** The text of cloud/src/departments.js */
export function render(ids) {
  return `/* Made by scripts/departments.mjs from "const CATS" in public/js/core/data.js. Do not edit by hand. */
export const DEPARTMENTS = ${JSON.stringify(ids)};
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ids = readDepartments(readFileSync(DATA_JS, "utf8"));
  writeFileSync(OUT_JS, render(ids));
  console.log("Departments:", ids.join(", "));
}
