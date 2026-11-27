// mkseed.mjs — writes the starting documents for a fresh publish: one JSON file per document under
// seed/, plus seed/manifest.json. Run: node mkseed.mjs
// Local only: never publish this file or the seed/ folder (scripts/mkfiles.py leaves them out).
//
// CRITICAL quirks:
// 1. Every seed doc goes through the page's own cleaner. A doc the page would drop fails HERE, not
//    silently on the host.
// 2. byFor returns "", so no made-up person id is ever stored. Docs that belong to a person
//    (votes/<id>) are therefore not seeded at all; real viewers create their own.
// 3. Stay under 50 docs: one ArtifactData batch is atomic and holds 50 writes at most.
// 4. Timestamps are relative to the moment this runs, so re-run it just before seeding.
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sampleDocs, cleanItem } from "./js/model.js";

const CLEANERS = { items: cleanItem };      // collection -> the cleaner the page uses for it

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "seed");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const manifest = [];
for (const d of sampleDocs(Date.now(), () => "")) {
  const clean = CLEANERS[d.collection];
  if (!clean) throw new Error("no cleaner registered for collection: " + d.collection);
  if (!clean(d.id, d.data)) throw new Error("seed doc rejected by the page's cleaner: " + d.collection + "/" + d.id);
  const file = join(out, (d.collection + "__" + d.id).replace(/[^A-Za-z0-9_.-]+/g, "_") + ".json");
  writeFileSync(file, JSON.stringify(d.data, null, 2) + "\n");
  manifest.push({ collection: d.collection, doc_id: d.id, file });
}

if (manifest.length > 45) throw new Error("too many seed docs for one batch: " + manifest.length);
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("wrote " + manifest.length + " docs to " + out);
