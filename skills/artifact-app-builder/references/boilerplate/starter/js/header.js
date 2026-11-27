// header.js — the status chip and the "here now" avatars. Owns #status and #here.
//
// The status chip is the page's one honest answer to "is my work saved?". It shows exactly one state,
// chosen by the store in priority order, and it is a button so a failed save can be retried from it.
import { S, $, el, clear, on } from "./state.js";
import { retryAll } from "./store.js";
import { peopleHere } from "./presence.js";
import { nameOf, initials } from "./people.js";

const STATUS = {
  boot: "Starting…",
  preview: "Preview · changes aren't saved",
  off: "Saving is off",
  failed: "Not saved · Retry",
  saving: "Saving…",
  offline: "Offline",
  readonly: "View only",
  saved: "Saved",
};

function renderStatus(st) {
  const b = $("status");
  b.dataset.st = st;
  b.textContent = STATUS[st] || "";
  b.disabled = st !== "failed";             // it only does something when there is something to retry
}

function renderHere() {
  const host = $("here");
  clear(host);
  const people = peopleHere();
  host.hidden = people.length < 2;          // alone is the normal case: say nothing
  if (people.length < 2) return;
  for (const p of people.slice(0, 5)) {
    const name = p.agent ? "Assistant" : p.me ? (S.meName || "You") : nameOf(p.uid);
    host.appendChild(el("span", { class: "av", role: "img", "aria-label": p.me ? name + " (you)" : name, title: name, data: { me: p.me ? "1" : "0" }, text: p.agent ? "AI" : initials(name) }));
  }
  if (people.length > 5) host.appendChild(el("span", { class: "av av-more", role: "img", "aria-label": (people.length - 5) + " more", text: "+" + (people.length - 5) }));
}

export function initHeader() {
  $("status").addEventListener("click", retryAll);
  on("status", renderStatus);
  on("peers", renderHere);
  on("names", renderHere);
  renderStatus("boot");
  renderHere();
}
