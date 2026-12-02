// Writes the server address into the app: www/config.js (read by the launcher screen) and
// capacitor.config.json (hosts the app may open inside itself). Run before `npx cap sync`.
// Address: MYGT_SERVER_URL in the environment, else serverUrl in mygt.config.json.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(readFileSync(join(root, "mygt.config.json"), "utf8"));
const url = (process.env.MYGT_SERVER_URL || cfg.serverUrl || "").trim().replace(/\/+$/, "");
let host;
try {
  host = new URL(url).host;
} catch {
  console.error(`Not a valid server address: "${url}". Use e.g. http://192.168.10.70:3000 or https://gt.kimfay.com`);
  process.exit(1);
}

writeFileSync(join(root, "www", "config.js"), `// written by scripts/set-server.mjs\nwindow.MYGT_SERVER = ${JSON.stringify(url)};\n`);

const capPath = join(root, "capacitor.config.json");
const cap = JSON.parse(readFileSync(capPath, "utf8"));
const hostOnly = new URL(url).hostname;
cap.server = {
  ...(cap.server || {}),
  allowNavigation: [...new Set([hostOnly, host, ...(cfg.extraHosts || [])])],
  // the laptop serves plain http on the office Wi-Fi; drop these once the server has HTTPS
  cleartext: url.startsWith("http:"),
  androidScheme: url.startsWith("http:") ? "http" : "https",
};
writeFileSync(capPath, JSON.stringify(cap, null, 2) + "\n");
console.log(`MyGTApp server: ${url}`);
