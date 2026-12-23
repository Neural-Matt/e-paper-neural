/**
 * A small, safe formula language for tracker columns, such as [Paid] / [Invoiced] * 100.
 * It never runs JavaScript. A missing value makes the result missing, so gaps are never counted as zero.
 */
export type Value = number | string | boolean | null;
type Node =
  | { t: "value"; v: Value }
  | { t: "field"; name: string }
  | { t: "op"; op: string; a: Node; b: Node }
  | { t: "neg"; a: Node }
  | { t: "call"; fn: string; args: Node[] };

export class FormulaError extends Error {}
const functions: Record<string, [number, number]> = {
  IF: [3, 3], AND: [1, 50], OR: [1, 50], NOT: [1, 1], SUM: [1, 50], AVERAGE: [1, 50], MIN: [1, 50], MAX: [1, 50], ABS: [1, 1], ROUND: [1, 2],
  TODAY: [0, 0], DAYS: [2, 2], CONCAT: [1, 50], ISBLANK: [1, 1], IFBLANK: [2, 2],
};
export const functionNames = Object.keys(functions);

const token = /\s*(?:(\d+(?:\.\d+)?)|"([^"]*)"|\[([^\]]+)\]|([A-Za-z]+)|(<=|>=|<>|[-+*/%&=<>(),]))/y;
const power: Record<string, number> = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "%": 4 };

export function parseFormula(source: string): Node {
  if (source.length > 1000) throw new FormulaError("The formula is too long.");
  const text = source.trim().replace(/^=/, "");
  const tokens: Array<{ k: "num" | "str" | "field" | "word" | "sym"; v: string }> = [];
  token.lastIndex = 0;
  while (token.lastIndex < text.trimEnd().length) {
    const at = token.lastIndex, m = token.exec(text);
    if (!m) throw new FormulaError(`Unexpected "${text.slice(at).trim()[0]}".`);
    const i = [1, 2, 3, 4, 5].find((n) => m[n] !== undefined)!;
    tokens.push({ k: (["num", "str", "field", "word", "sym"] as const)[i - 1], v: m[i] });
  }
  if (!tokens.length) throw new FormulaError("Enter a formula.");
  let pos = 0, depth = 0;
  const expect = (v: string) => { if (tokens[pos]?.v !== v || tokens[pos].k !== "sym") throw new FormulaError(`Expected "${v}".`); pos++; };
  const unary = (): Node => {
    const t = tokens[pos++];
    if (!t) throw new FormulaError("The formula is not finished.");
    if (++depth > 100) throw new FormulaError("The formula is too deeply nested.");
    try {
      if (t.k === "num") return { t: "value", v: Number(t.v) };
      if (t.k === "str") return { t: "value", v: t.v };
      if (t.k === "field") return { t: "field", name: t.v.trim() };
      if (t.k === "sym" && t.v === "-") return { t: "neg", a: unary() };
      if (t.k === "sym" && t.v === "(") { const inner = binary(0); expect(")"); return inner; }
      if (t.k === "word") {
        const fn = t.v.toUpperCase();
        if (fn === "TRUE" || fn === "FALSE") return { t: "value", v: fn === "TRUE" };
        const arity = Object.hasOwn(functions, fn) ? functions[fn] : null;
        if (!arity) throw new FormulaError(`Unknown word "${t.v}". Put column names in square brackets.`);
        expect("(");
        const args: Node[] = [];
        if (tokens[pos]?.v === ")" && tokens[pos].k === "sym") pos++;
        else { do args.push(binary(0)); while (tokens[pos]?.k === "sym" && tokens[pos].v === "," && ++pos); expect(")"); }
        if (args.length < arity[0] || args.length > arity[1]) throw new FormulaError(`${fn} has the wrong number of values.`);
        return { t: "call", fn, args };
      }
      throw new FormulaError(`Unexpected "${t.v}".`);
    } finally { depth--; }
  };
  const binary = (min: number): Node => {
    let left = unary();
    while (tokens[pos]?.k === "sym" && power[tokens[pos].v] > min) {
      const op = tokens[pos++].v;
      left = { t: "op", op, a: left, b: binary(power[op]) };
    }
    return left;
  };
  const tree = binary(0);
  if (pos < tokens.length) throw new FormulaError(`Unexpected "${tokens[pos].v}".`);
  return tree;
}

export function formulaFields(node: Node): string[] {
  if (node.t === "field") return [node.name];
  if (node.t === "op") return [...formulaFields(node.a), ...formulaFields(node.b)];
  if (node.t === "neg") return formulaFields(node.a);
  return node.t === "call" ? node.args.flatMap(formulaFields) : [];
}

const blank = (v: Value) => v === null || v === "";
export const toNumber = (v: Value): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (blank(v)) return null;
  const n = Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
};
const day = (v: Value) => { const t = typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(`${v.slice(0, 10)}T00:00:00Z`) : NaN; return Number.isNaN(t) ? null : t; };

export function evaluate(node: Node, field: (name: string) => Value, today: string): Value {
  const run = (n: Node) => evaluate(n, field, today);
  switch (node.t) {
    case "value": return node.v;
    case "field": return field(node.name);
    case "neg": { const n = toNumber(run(node.a)); return n === null ? null : -n; }
    case "op": {
      const a = run(node.a), b = run(node.b);
      if (node.op === "&") return `${a ?? ""}${b ?? ""}`;
      if (blank(a) || blank(b)) return null;
      if (power[node.op] === 1) {
        const x = toNumber(a), y = toNumber(b);
        const c = x !== null && y !== null ? x - y : String(a).toLowerCase() < String(b).toLowerCase() ? -1 : String(a).toLowerCase() > String(b).toLowerCase() ? 1 : 0;
        return { "=": c === 0, "<>": c !== 0, "<": c < 0, ">": c > 0, "<=": c <= 0, ">=": c >= 0 }[node.op]!;
      }
      const x = toNumber(a), y = toNumber(b);
      if (x === null || y === null) return null;
      const r = { "+": x + y, "-": x - y, "*": x * y, "/": x / y, "%": x % y }[node.op]!;
      // Dividing by zero has no answer, so it is missing, not infinite.
      return Number.isFinite(r) ? r : null;
    }
    case "call": {
      if (node.fn === "IF") { const c = run(node.args[0]); return blank(c) ? null : run(node.args[c && c !== "0" ? 1 : 2]); }
      if (node.fn === "TODAY") return today;
      const args = node.args.map(run);
      if (node.fn === "ISBLANK") return blank(args[0]);
      if (node.fn === "IFBLANK") return blank(args[0]) ? args[1] : args[0];
      if (node.fn === "CONCAT") return args.map((a) => a ?? "").join("");
      if (node.fn === "DAYS") { const a = day(args[0]), b = day(args[1]); return a === null || b === null ? null : Math.round((a - b) / 86_400_000); }
      if (args.some(blank)) return null;
      if (node.fn === "AND") return args.every(Boolean);
      if (node.fn === "OR") return args.some(Boolean);
      if (node.fn === "NOT") return !args[0];
      const n = args.map(toNumber);
      if (n.some((v) => v === null)) return null;
      const v = n as number[];
      switch (node.fn) {
        case "SUM": return v.reduce((s, x) => s + x, 0);
        case "AVERAGE": return v.reduce((s, x) => s + x, 0) / v.length;
        case "MIN": return Math.min(...v);
        case "MAX": return Math.max(...v);
        case "ABS": return Math.abs(v[0]);
        case "ROUND": { const f = 10 ** Math.max(0, Math.min(10, v[1] ?? 0)); return Math.round((v[0] + Math.sign(v[0]) * Number.EPSILON) * f) / f; }
      }
      return null;
    }
  }
}
