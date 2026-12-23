#!/usr/bin/env node
// Refreshes the HLD/LLD syllabus embedded in public/sdc/index.html (the study
// checklist at learn.vishalpanwar.in) from FAANGPlus's public course trees.
// Run weekly by .github/workflows/syllabus.yml; also fine to run by hand:
//
//   node scripts/sync-syllabus.mjs            update the page if lessons changed
//   node scripts/sync-syllabus.mjs --check    only report what changed
//
// Lesson keys ("hld/key-concepts/<page id>") are FAANGPlus page ids, so ticks,
// revisions and notes saved against them survive renames and moves. Writes a
// commit message to $SYNC_MESSAGE_FILE when that's set and something changed.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const PAGE = fileURLToPath(new URL("../public/sdc/index.html", import.meta.url));
const TREE = (course, part) => `https://api.faangplus.com/api/lessons/course/${course}/${part}/tree.json`;
const COURSES = [["hld", "HLD"], ["lld", "LLD"]];
const PARTS = [["key-concepts", "Key concepts"], ["key-problems", "Key problems"], ["advanced-concepts", "Advanced concepts"], ["advanced-problems", "Advanced problems"]];
const check = process.argv.includes("--check");
const byOrder = (key) => (a, b) => (a[key] || 0) - (b[key] || 0);

async function tree(course, part) {
  const response = await fetch(TREE(course, part), { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`${course}/${part}: HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.topics)) throw new Error(`${course}/${part}: no topics in the response`);
  return data;
}

// Same shape as the page's SYLLABUS: course → parts → topics → groups → lessons.
async function build() {
  const out = [];
  for (const [course, label] of COURSES) {
    const parts = [];
    for (const [part, partLabel] of PARTS) {
      const data = await tree(course, part);
      const topics = [];
      for (const topic of [...data.topics].sort(byOrder("order"))) {
        const groups = [];
        for (const sub of [...(topic.subtopics || [])].sort(byOrder("order"))) {
          const pages = [...(sub.pages || [])].sort(byOrder("pageOrder")).map((p) => ({
            k: `${course}/${part}/${p.id}`,
            t: p.title,
            m: p.estimatedMinutes || 0,
            s: (p.summary || "").slice(0, 220),
            u: `/practice/${course}/${part}/${topic.id}/${sub.id}/${p.id}`,
          }));
          if (pages.length) groups.push({ g: sub.title === "Topic pages" ? "" : sub.title, p: pages });
        }
        if (groups.length) topics.push({ t: topic.title, gs: groups });
      }
      parts.push({ k: part, t: partLabel, topics });
    }
    out.push({ k: course, t: label, parts });
  }
  return out;
}

function flat(syllabus) {
  const lessons = new Map();
  for (const c of syllabus) for (const p of c.parts) for (const t of p.topics) for (const g of t.gs) for (const l of g.p) {
    lessons.set(l.k, { ...l, course: c.t, part: p.t, topic: t.t });
  }
  return lessons;
}

const SYLLABUS_LINE = /const SYLLABUS = (\[.*?\]);\n/;
const FOOTER = /\d+ HLD and \d+ LLD lessons, copied from faangplus\.com on [^.]+\./;
// JSON inside a <script>: keep "</" from closing it.
const embed = (value) => JSON.stringify(value).replace(/<\//g, "<\\/");

const html = await readFile(PAGE, "utf8");
const match = SYLLABUS_LINE.exec(html);
if (!match || !FOOTER.test(html)) throw new Error("Couldn't find SYLLABUS or the footer line in public/sdc/index.html");
const before = JSON.parse(match[1].replace(/<\\\//g, "</"));
const after = await build();

const old = flat(before), now = flat(after);
// A broken or half-empty response shouldn't wipe the checklist.
if (now.size < old.size * 0.8) throw new Error(`Only ${now.size} lessons came back (the page has ${old.size}); not updating.`);

const added = [...now.values()].filter((l) => !old.has(l.k));
const removed = [...old.values()].filter((l) => !now.has(l.k));
const renamed = [...now.values()].filter((l) => old.has(l.k) && old.get(l.k).t !== l.t);
const count = (course) => [...now.values()].filter((l) => l.course === course).length;

if (embed(before) === embed(after)) {
  console.log(`No changes: ${now.size} lessons, same as the page.`);
  process.exit(0);
}

const lines = [
  `${now.size} lessons (HLD ${count("HLD")}, LLD ${count("LLD")}): ${added.length} new, ${removed.length} removed, ${renamed.length} renamed.`,
  ...added.map((l) => `+ ${l.course} · ${l.topic}: ${l.t}`),
  ...removed.map((l) => `- ${l.course} · ${l.topic}: ${l.t}`),
  ...renamed.map((l) => `~ ${old.get(l.k).t} → ${l.t}`),
];
console.log(lines.join("\n"));
if (check) process.exit(0);

const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const updated = html
  .replace(SYLLABUS_LINE, () => `const SYLLABUS = ${embed(after)};\n`)
  .replace(FOOTER, `${count("HLD")} HLD and ${count("LLD")} LLD lessons, copied from faangplus.com on ${date}.`);
await writeFile(PAGE, updated);
console.log(`Updated ${PAGE}`);

if (process.env.SYNC_MESSAGE_FILE) {
  const title = added.length ? `learn: ${added.length} new lesson${added.length === 1 ? "" : "s"} from FAANGPlus` : "learn: syllabus changes from FAANGPlus";
  await writeFile(process.env.SYNC_MESSAGE_FILE, `${title}\n\n${lines.slice(0, 80).join("\n")}\n`);
}

// The WhatsApp message (via the admin alert gateway, vp-monitor/api/admin/_routes/notify.js),
// only when there are new lessons: one line per topic, with its new lessons.
if (process.env.SYNC_NOTIFY_FILE && added.length) {
  const topics = new Map();
  for (const l of added) {
    const key = `${l.course} · ${l.topic}`;
    topics.set(key, [...(topics.get(key) || []), l]);
  }
  const minutes = added.reduce((sum, l) => sum + (l.m || 0), 0);
  const body = [...topics].slice(0, 15).map(([topic, ls]) => `${topic}: ${ls.map((l) => l.t).join(", ")}`);
  if (topics.size > 15) body.push(`…and ${topics.size - 15} more topics`);
  body.push(`${added.length} lesson${added.length === 1 ? "" : "s"}, about ${minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`} of reading.${removed.length ? ` ${removed.length} removed.` : ""}`);
  await writeFile(process.env.SYNC_NOTIFY_FILE, JSON.stringify({
    source: "learn",
    kind: "info",
    icon: "📚",
    title: `${added.length} new lesson${added.length === 1 ? "" : "s"} on your study checklist`,
    lines: body,
    url: "https://learn.vishalpanwar.in",
  }));
}
