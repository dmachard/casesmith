import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const srcDir = path.join(root, "src");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (full.endsWith(".ts")) out.push(full);
  }
  return out;
}

function resolveImport(fromFile, spec) {
  if (!spec.startsWith(".")) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const cand of [base, `${base}.ts`, path.join(base, "index.ts")]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return path.relative(root, cand);
  }
  return null;
}

const graph = new Map();
const importRe = /(?:^|\n)\s*(?:import|export)\s+(?!type\s+\{)(?!type\s+\*)(?:[^;"']*from\s+)?["']([^"']+)["']/g;

for (const file of walk(srcDir)) {
  const rel = path.relative(root, file);
  const txt = fs.readFileSync(file, "utf8");
  const deps = [];
  let match;
  while ((match = importRe.exec(txt))) {
    const stmt = match[0];
    const named = stmt.match(/^\s*(?:import|export)\s*\{([^}]*)\}\s*from/);
    if (named) {
      const items = named[1]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (items.length > 0 && items.every((s) => s.startsWith("type "))) continue;
    }
    const resolved = resolveImport(file, match[1]);
    if (resolved) deps.push(resolved);
  }
  graph.set(rel, [...new Set(deps)]);
}

const cycles = [];
const visited = new Set();
const stack = new Set();
const trail = [];

function dfs(node) {
  visited.add(node);
  stack.add(node);
  trail.push(node);
  for (const next of graph.get(node) ?? []) {
    if (!visited.has(next)) dfs(next);
    else if (stack.has(next)) {
      const cycle = trail.slice(trail.indexOf(next)).concat(next).join(" -> ");
      if (!cycles.includes(cycle)) cycles.push(cycle);
    }
  }
  trail.pop();
  stack.delete(node);
}

for (const node of graph.keys()) {
  if (!visited.has(node)) dfs(node);
}

if (cycles.length > 0) {
  console.error(`Runtime circular imports detected (${cycles.length}):`);
  for (const c of cycles) console.error(`  ${c}`);
  process.exit(1);
}
console.log("No runtime circular imports found.");
