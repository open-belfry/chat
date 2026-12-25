// <define:import.meta.env>
var define_import_meta_env_default = {};

// src/config.ts
var env = define_import_meta_env_default;
var host = typeof location === "undefined" ? "" : location.hostname;
var servedByBelfry = env.VITE_THEME === "belfry" && host.includes(".") && !/^[\d.]+$/.test(host) && host !== "localhost";
var DOMAIN = env.VITE_BELFRY_DOMAIN || (host.startsWith("apps.") || host.startsWith("chat.") ? host.slice(5) : servedByBelfry ? host : "belfry.opensourcevillage.org");
var THEME_IS_BELFRY = env.VITE_THEME === "belfry";
var THEME = THEME_IS_BELFRY ? "belfry" : "osv";
var DOMAIN_RE = /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
var DOMAINS_KEY = "belfry-domains:" + DOMAIN;
function cleanDomains(v) {
  if (!v || typeof v !== "object") return null;
  const o = v;
  const one = (x) => typeof x === "string" && DOMAIN_RE.test(x.trim().toLowerCase()) ? x.trim().toLowerCase() : "";
  const list = (x) => Array.isArray(x) ? x.slice(0, 20).map(one).filter(Boolean) : [];
  const primary = one(o.primary);
  if (!primary) return null;
  return { primary, others: [...list(o.also), ...list(o.redirects)] };
}
function storedDomains() {
  if (THEME !== "belfry" || env.VITE_BELFRY_DOMAIN) return null;
  try {
    return cleanDomains(JSON.parse(localStorage.getItem(DOMAINS_KEY) ?? "null"));
  } catch {
    return null;
  }
}
var pageDomain = DOMAIN.toLowerCase();
var domains = storedDomains();
var PRIMARY = domains?.primary ?? DOMAIN;
var OWN = [.../* @__PURE__ */ new Set([pageDomain, ...domains ? [domains.primary, ...domains.others] : []])];
var fromPage = !env.VITE_BELFRY_DOMAIN && (host.startsWith("apps.") || host.startsWith("chat.") || servedByBelfry);
var OWN_HOSTS = ["", "chat.", "belfry.", "pass.", "apps.", "preview."];
var isOwnHost = (h) => {
  const x = h.trim().toLowerCase();
  return OWN.some((d) => OWN_HOSTS.some((p) => x === p + d));
};
var RELAY_KEY = "belfry-community-relay:" + DOMAIN;
var relayTests = env.VITE_TEST_RELAYS === "1";
var relayFromDiscovery = THEME_IS_BELFRY && !env.VITE_MAIN_RELAY && (fromPage || relayTests);
function cleanRelay(raw, own = OWN) {
  if (typeof raw !== "string" || raw.length > 300) return "";
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    return "";
  }
  if (!(u.protocol === "wss:" || relayTests && u.protocol === "ws:")) return "";
  if (u.username || u.password || u.search || u.hash || u.pathname !== "/" && u.pathname !== "") return "";
  const h = u.hostname.toLowerCase();
  const ok = own.some((d) => h === d || h.endsWith("." + d)) || relayTests && typeof location !== "undefined" && h === location.hostname.toLowerCase();
  return ok ? `${u.protocol}//${u.host.toLowerCase()}` : "";
}
var relayFallback = () => domains && domains.primary !== pageDomain ? `wss://relay.${DOMAIN}` : `wss://relay.members.${DOMAIN}`;
function storedRelay() {
  if (!relayFromDiscovery) return "";
  try {
    return cleanRelay(localStorage.getItem(RELAY_KEY) ?? "");
  } catch {
    return "";
  }
}
var cachedRelay = storedRelay();
var communityRelay = env.VITE_MAIN_RELAY || cachedRelay || relayFallback();
var CONSOLE_KEY = "belfry-console:" + DOMAIN;
function cleanConsole(raw) {
  if (typeof raw !== "string" || raw.length > 300) return "";
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    return "";
  }
  if (u.protocol !== "https:" || u.port || u.username || u.password || u.search || u.hash || u.pathname !== "/" && u.pathname !== "") return "";
  return isOwnHost(u.hostname) ? `https://${u.hostname.toLowerCase()}` : "";
}
var consoleUrl = (() => {
  try {
    return cleanConsole(localStorage.getItem(CONSOLE_KEY) ?? "");
  } catch {
    return "";
  }
})();
var BELFRY = {
  domain: DOMAIN,
  apps: `https://apps.${DOMAIN}`,
  // Keycast: sign-in, bunker
  pass: `https://pass.${DOMAIN}`,
  // the pass at the door (/me)
  // the belfry's API (NIP-98): belfry.<domain>/api/v1; the village look's belfry has pass.<domain>/api
  api: THEME_IS_BELFRY ? `https://belfry.${DOMAIN}/api/v1` : `https://pass.${DOMAIN}/api`,
  shop: `https://shop.${DOMAIN}`,
  // invite pages and payment
  groupsRelay: env.VITE_GROUPS_RELAY || `wss://groups-relay.${DOMAIN}`,
  // NIP-29 (zooid)
  mainRelay: communityRelay,
  // the members-only relay: profiles, calendar, DMs (rnostr; above)
  blossom: env.VITE_BLOSSOM || `https://blossom.${DOMAIN}`,
  // VITE_BLOSSOM: tests only (a local stub)
  bunkerRelay: `wss://bunker.${DOMAIN}`
};
var CONNECT = (env.VITE_SIGNIN || (THEME === "belfry" ? "connect" : "keycast")) === "connect";
var SIGNIN = CONNECT ? {
  authorize: `https://belfry.${DOMAIN}/connect/authorize`,
  token: `https://belfry.${DOMAIN}/connect/token`,
  revoke: `https://belfry.${DOMAIN}/connect/revoke`,
  logout: `https://belfry.${DOMAIN}/connect/logout`
} : {
  authorize: `${BELFRY.apps}/api/oauth/authorize`,
  token: `${BELFRY.apps}/api/oauth/token`,
  revoke: `${BELFRY.apps}/api/oauth/revoke`,
  logout: `${BELFRY.apps}/api/auth/oidc/logout`
};
function getBackend() {
  const q = new URLSearchParams(location.search).get("backend");
  if (q === "demo" || q === "belfry") {
    try {
      localStorage.setItem("osv-backend", q);
    } catch {
    }
    return q;
  }
  try {
    const v = localStorage.getItem("osv-backend");
    if (v === "demo" || v === "belfry") return v;
  } catch {
  }
  return "belfry";
}
var ACCESS = { grant: 8534, revoke: 8535, invite: 8536, request: 8537, receipt: 8538 };
var ACCESS_KINDS = [ACCESS.grant, ACCESS.revoke, ACCESS.invite, ACCESS.receipt];
var DISCOVERY_SET = !!env.VITE_DISCOVERY;
var DISCOVERY = env.VITE_DISCOVERY || `https://${BELFRY.domain}/.well-known/belfry.json`;
var TEST_RELAYS = env.VITE_TEST_RELAYS === "1";

// src/core/mailfrom.ts
var KEY = "belfry-mail-from";
var ADDRESS = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,180}\.[a-z]{2,24}$/;
var from = "";
try {
  const v = localStorage.getItem(KEY) ?? "";
  if (ADDRESS.test(v)) from = v;
} catch {
}
var listeners = /* @__PURE__ */ new Set();
var pinned = false;
function setMailFrom(mail) {
  if (pinned) return;
  const v = mail && typeof mail === "object" ? mail.from : void 0;
  const next = typeof v === "string" && ADDRESS.test(v.trim().toLowerCase()) ? v.trim().toLowerCase() : "";
  if (next === from) return;
  from = next;
  try {
    if (from) localStorage.setItem(KEY, from);
    else localStorage.removeItem(KEY);
  } catch {
  }
  listeners.forEach((f) => f());
}
var mailFrom = () => from;
var onMailFrom = (f) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
var TABLE = [
  ["Gmail", ["gmail.com", "googlemail.com"], (s) => s ? `https://mail.google.com/mail/u/0/#search/from%3A${encodeURIComponent(s)}` : "https://mail.google.com/"],
  ["Outlook", ["outlook.com", "hotmail.com", "live.com", "msn.com", "hotmail.fr", "outlook.fr", "live.fr", "hotmail.co.uk"], () => "https://outlook.live.com/mail/"],
  ["Yahoo Mail", ["yahoo.com", "ymail.com"], () => "https://mail.yahoo.com/"],
  ["iCloud Mail", ["icloud.com", "me.com", "mac.com"], () => "https://www.icloud.com/mail"],
  ["Proton Mail", ["proton.me", "protonmail.com", "pm.me"], () => "https://mail.proton.me/"],
  ["Fastmail", ["fastmail.com", "fastmail.fm"], () => "https://app.fastmail.com/"]
];
function mailProvider(email, sender = from) {
  const m = /^[^@\s]+@([a-z0-9.-]+)$/.exec(email.trim().toLowerCase());
  if (!m) return null;
  const d = m[1];
  for (const [name, domains2, url] of TABLE)
    if (domains2.includes(d) || name === "Yahoo Mail" && /^yahoo\.[a-z]{2,3}(\.[a-z]{2})?$/.test(d)) return { name, url: url(sender) };
  return null;
}
if (typeof window !== "undefined" && getBackend() === "demo") window.__demoMailFrom = (v) => {
  pinned = false;
  setMailFrom({ from: v });
  pinned = true;
};
export {
  mailFrom,
  mailProvider,
  onMailFrom,
  setMailFrom
};
