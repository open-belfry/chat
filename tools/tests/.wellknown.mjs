// src/core/wellknown.ts
var now = /* @__PURE__ */ new Map();
var KEY = "belfry-wk:";
var hint = (d) => {
  try {
    const v = localStorage.getItem(KEY + d);
    return v === "belfry" || v === "root" ? v : null;
  } catch {
    return null;
  }
};
var keep = (d, h) => {
  now.set(d, h);
  try {
    localStorage.setItem(KEY + d, h);
  } catch {
  }
};
var ROOT_MS = 8e3;
var ROOT_AGAIN_MS = 3e3;
var BELFRY_MS = 8e3;
var usable = (file, status, j) => status >= 200 && status < 300 && !!j && typeof j === "object" && !Array.isArray(j) && (file !== "belfry.json" || !!j.relays && typeof j.relays === "object");
async function ask(url, ms, init) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...init, credentials: "omit", signal: ctl.signal });
    const text = await r.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = void 0;
    }
    return { status: r.status, json };
  } finally {
    clearTimeout(timer);
  }
}
var answer = (g) => new Response(JSON.stringify(g.json ?? null), { status: g.status === 204 || g.status === 304 || g.status < 200 || g.status > 599 ? 502 : g.status, headers: { "Content-Type": "application/json" } });
async function wellKnown(domain, file, query = "", init = {}) {
  const d = domain.toLowerCase();
  const root = `https://${d}/.well-known/${file}${query}`;
  const other = d.startsWith("belfry.") ? "" : `https://belfry.${d}/.well-known/${file}${query}`;
  const order = now.get(d) === "belfry" && other ? ["belfry", "root"] : ["root", "belfry"];
  let said, saidRoot, failed;
  for (const h of order) {
    const url = h === "root" ? root : other;
    if (!url) continue;
    try {
      const g2 = await ask(url, h === "belfry" ? BELFRY_MS : hint(d) === "belfry" ? ROOT_AGAIN_MS : ROOT_MS, init);
      if (usable(file, g2.status, g2.json)) {
        keep(d, h);
        return answer(g2);
      }
      if (h === "root") saidRoot = g2;
      said ??= g2;
    } catch (e) {
      failed ??= e;
    }
  }
  const g = saidRoot ?? said;
  if (g) return answer(g);
  throw failed ?? new Error("no answer");
}
var forgetWellKnown = () => now.clear();
export {
  forgetWellKnown,
  wellKnown
};
