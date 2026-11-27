// caps.js — the only module that touches window.claude. Copy it unchanged.
//
// CRITICAL quirks:
// 1. claude.use(name) resolves to the namespace, or to null when the capability is not available in this
//    view (not declared, switched off, a signed-out visitor, a local file). null is a normal answer.
// 2. With no host at all, use() can take about 10 s to answer, and a broken host may never answer. The race
//    below turns "never" into null, so the page always reaches its local mode.
// 3. Ask once per capability. Every caller shares the same promise.
import { emit } from "./state.js";

const USE_TIMEOUT_MS = 12000;

// undefined = still loading, null = not available in this view, object/function = ready
export const caps = { db: undefined, room: undefined, user: undefined, sample: undefined, downloads: undefined, assets: undefined };

const pending = new Map();

export function loadCap(name) {
  if (pending.has(name)) return pending.get(name);
  const host = window.claude;
  const use = host && typeof host.use === "function" ? host.use : null;
  const asked = use ? Promise.resolve().then(() => use.call(host, name)).catch(() => null) : Promise.resolve(null);
  const p = Promise.race([asked, new Promise((res) => setTimeout(() => res(null), USE_TIMEOUT_MS))])
    .then((ns) => { caps[name] = ns || null; emit("cap:" + name, caps[name]); return caps[name]; });
  pending.set(name, p);
  return p;
}

// A capability went away for good in this view (revoked, removed, disabled).
export function dropCap(name) {
  if (caps[name] === null) return;
  caps[name] = null;
  emit("cap:" + name, null);
}

export function hasHost() { return !!(window.claude && typeof window.claude.use === "function"); }
