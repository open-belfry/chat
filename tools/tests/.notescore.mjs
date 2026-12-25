// src/core/notescore.ts
var NOTE_KIND = 30023;
var SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
var MAX_TITLE = 120;
var MAX_SUMMARY = 280;
var MAX_BODY = 6e4;
var tagOf = (e, k) => e.tags.find((t) => t[0] === k)?.[1];
var newestFirst = (a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1);
function isNoteEvent(e) {
  if (e.kind !== NOTE_KIND || !e.tags.some((t) => t[0] === "note" && t[1] === "1")) return false;
  const d = tagOf(e, "d") ?? "";
  const title = (tagOf(e, "title") ?? "").trim();
  return d.length >= 1 && d.length <= 60 && SLUG_RE.test(d) && !!title && [...title].length <= MAX_TITLE && !!e.content.trim() && e.content.length <= MAX_BODY && !!tagOf(e, "h");
}
var noteAddr = (author, d) => `${NOTE_KIND}:${author}:${d}`;
function noteDeletions(evs, copyAddr) {
  const out = /* @__PURE__ */ new Map();
  const mark = (addr, at) => {
    if ((out.get(addr) ?? -1) < at) out.set(addr, at);
  };
  for (const e of evs) {
    if (e.kind === 5) {
      for (const t of e.tags) if (t[0] === "a" && t[1]?.startsWith(NOTE_KIND + ":") && t[1].split(":")[1] === e.pubkey) mark(t[1], e.created_at);
    } else if (e.kind === 9005) {
      for (const t of e.tags) {
        const a = t[0] === "e" ? copyAddr.get(t[1]) : void 0;
        if (a) mark(a, e.created_at);
      }
    }
  }
  return out;
}
function resolveNotes(evs) {
  const byAddr = /* @__PURE__ */ new Map();
  const copyAddr = /* @__PURE__ */ new Map();
  for (const e of evs) {
    if (!isNoteEvent(e)) continue;
    const a = noteAddr(e.pubkey, tagOf(e, "d"));
    copyAddr.set(e.id, a);
    const l = byAddr.get(a);
    if (l) {
      if (!l.some((x) => x.id === e.id)) l.push(e);
    } else byAddr.set(a, [e]);
  }
  const deleted = noteDeletions(evs, copyAddr);
  const notes = /* @__PURE__ */ new Map();
  for (const [addr, all] of byAddr) {
    const gone = deleted.get(addr) ?? -1;
    const live = all.filter((e) => e.created_at > gone).sort(newestFirst);
    if (!live.length) continue;
    const ev = live[0];
    const oldest = live[live.length - 1];
    const pub = Number(tagOf(ev, "published_at"));
    const published = Number.isFinite(pub) && pub > 0 && /^\d+$/.test(tagOf(ev, "published_at") ?? "") && pub <= ev.created_at + 300 ? pub : oldest.created_at;
    notes.set(addr, {
      addr,
      author: ev.pubkey,
      d: tagOf(ev, "d"),
      ev,
      copies: live.slice().reverse(),
      h: tagOf(ev, "h"),
      title: tagOf(ev, "title").trim(),
      summary: (tagOf(ev, "summary") ?? "").trim().slice(0, MAX_SUMMARY),
      body: ev.content,
      published,
      edited: ev.created_at - published > 60,
      editedAt: ev.created_at,
      public: ev.tags.some((t) => t[0] === "public")
    });
  }
  return { notes, deleted };
}
function slugOf(title) {
  const s = title.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/ø/g, "o").replace(/ł/g, "l").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const cut = s.slice(0, 60).replace(/-+$/, "");
  return cut || "note";
}
function freeSlug(title, taken) {
  const base = slugOf(title);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suf = "-" + n;
    const b = base.slice(0, 60 - suf.length).replace(/-+$/, "") || "note";
    if (!taken.has(b + suf)) return b + suf;
  }
}
function noteLead(n, max = 300) {
  if (n.summary) return n.summary;
  const t = n.body.replace(/```[\s\S]*?(```|$)/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1").replace(/^\s*\|?\s*:?-{3,}.*$/gm, " ").replace(/^[ \t]{0,3}(#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+\[[ xX]\][ \t]+|[-*+][ \t]+|\d+[.)][ \t]+)/gm, "").replace(/\|/g, " ").replace(/(\*\*|__|~~|`)/g, "").replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*/g, "$1$2").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, "") + "\u2026" : t;
}
var readMinutes = (body) => Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 200));
function addressesFor(audience, username, d, isPublic, domain) {
  if (!username || audience === "private" || audience === "event") return {};
  const path = `${username}/notes/${d}`;
  return {
    ...audience === "open" || isPublic ? { members: `https://members.${domain}/${path}` } : {},
    ...isPublic ? { public: `https://${domain}/${path}` } : {}
  };
}
export {
  MAX_BODY,
  MAX_SUMMARY,
  MAX_TITLE,
  NOTE_KIND,
  SLUG_RE,
  addressesFor,
  freeSlug,
  isNoteEvent,
  noteAddr,
  noteDeletions,
  noteLead,
  readMinutes,
  resolveNotes,
  slugOf
};
