// Builds the same Excel files as the app's "Download for the teams" buttons, outside the browser.
// Run by tools/export_secondary_outlets.py, which copies this file and ccc-web/src/lib/{export-8020,productivity,format}.ts
// into a temporary folder inside ccc-web (so `exceljs` resolves from ccc-web/node_modules). Needs Node 22.6+ (runs .ts directly).
//
//   node run.mjs <folder with <Region>.json from `php artisan ccc:export-secondary`> <output folder>
import fs from "node:fs";
import path from "node:path";

const [jsonDir, outDir] = process.argv.slice(2);
if (!jsonDir || !outDir) {
  console.error("usage: node run.mjs <json dir> <out dir>");
  process.exit(2);
}

// the builder ends by "clicking a download link": catch the file and write it to disk instead
let lastBlob = null;
const pending = [];
const written = [];
globalThis.URL.createObjectURL = (b) => { lastBlob = b; return "blob:export"; };
globalThis.URL.revokeObjectURL = () => {};
globalThis.document = {
  body: { appendChild() {} },
  createElement: () => ({
    click() {
      const name = this.download, blob = lastBlob;
      pending.push(blob.arrayBuffer().then((buf) => { fs.writeFileSync(path.join(outDir, name), Buffer.from(buf)); written.push(name); }));
    },
    remove() {},
  }),
};

const { downloadRegion, downloadAllRegions } = await import("./export-8020.ts");
const regions = fs.readdirSync(jsonDir).filter((f) => f.endsWith(".json")).sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(jsonDir, f), "utf8")));
if (!regions.length) {
  console.error("no region data");
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
for (const x of regions) await downloadRegion(x, x.region);
await downloadAllRegions(regions[0].day, regions);
await Promise.all(pending);
console.log(JSON.stringify(written));
