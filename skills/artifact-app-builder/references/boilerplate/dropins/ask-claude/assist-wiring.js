// assist-wiring.js — EXAMPLE wiring for the starter app. This is the file you rewrite for your app:
// it decides what is sent to Claude and what Claude is asked to do with it.
//
// main.js gets two lines:
//     import { wireAssist } from "./assist-wiring.js";
//     wireAssist();                       // inside boot(), before initStore()
//
// CRITICAL quirks:
// 1. Send what the viewer can SEE. If a filter hides rows, leave them out, so the on-screen note
//    ("What you see in this list is sent") stays true.
// 2. Send text and numbers only. No viewer ids, no names unless the task needs them.
// 3. role and task are YOUR words. Never build them from stored text.
// 4. Return null when there is nothing worth sending; the panel says so and no call is made.
import { S } from "./state.js";
import { sortItems, tally } from "./model.js";
import { initAssist } from "./assist.js";

function gather() {
  const counts = tally(S.votes);
  const items = sortItems(Array.from(S.items.values())).filter((it) => !(S.prefs.hideDone && it.done));
  if (!items.length) return null;
  const line = (it) => it.text + " (" + (counts.get(it.id) || 0) + " votes)";
  return {
    role: "You are helping a small team read their shared shortlist.",
    task: [
      "In at most 4 short plain-text lines, say what the list is about, which open items have the most votes,",
      "and what looks finished. No markdown, no headings, no preamble.",
    ],
    label: "LIST-DATA",
    title: "Shortlist",
    blocks: [
      { heading: "Open", lines: items.filter((it) => !it.done).map(line) },
      { heading: "Done", lines: items.filter((it) => it.done).map(line) },
    ],
    keep: "first",
  };
}

export function wireAssist() { initAssist({ gather }); }
