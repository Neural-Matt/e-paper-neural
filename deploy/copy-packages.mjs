// Copies packages, and everything they depend on, into another folder's node_modules.
import { cpSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";

const [out, ...names] = process.argv.slice(2), done = new Set();
function copy(name) {
  const from = path.join("node_modules", name);
  if (done.has(name) || !existsSync(from)) return;
  done.add(name);
  cpSync(from, path.join(out, "node_modules", name), { recursive: true, dereference: true });
  const { dependencies = {} } = JSON.parse(readFileSync(path.join(from, "package.json"), "utf8"));
  Object.keys(dependencies).forEach(copy);
}
names.forEach(copy);
console.log(`Copied ${done.size} packages.`);
