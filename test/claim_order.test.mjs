// The runner is serial, so the order it claims runs in decides how long a deploy waits.
// Gate work (checks, replays of the new version, comparisons) goes before ordinary agent runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { CLAIM_NEXT } from "../worker/src/runner.js";

function db(runs) {
  const d = new DatabaseSync(":memory:");
  d.exec(readFileSync(new URL("../worker/schema.sql", import.meta.url), "utf8"));
  const add = d.prepare("INSERT INTO runs (id, project, kind, agent, trigger, version, status, queued_at) VALUES (?, 'p', ?, ?, ?, 'v', 'queued', ?)");
  for (const [id, kind, trigger, at] of runs) add.run(id, kind, kind === "agent" ? "a" : null, trigger, at);
  return d;
}

const claimAll = (d, t = 1000) => {
  const order = [];
  for (;;) {
    const run = d.prepare(CLAIM_NEXT).get(t, t, t);
    if (!run) return order;
    order.push(run.id);
  }
};

test("gate runs are claimed before older agent runs, each group oldest first", () => {
  const d = db([
    ["issue-1", "agent", "http", 10],
    ["issue-2", "agent", "schedule", 20],
    ["check", "check", "deploy", 30],
    ["replay", "agent", "replay", 40],
    ["compare", "compare", "deploy", 50],
    ["issue-3", "agent", "http", 60],
  ]);
  assert.deepEqual(claimAll(d), ["check", "replay", "compare", "issue-1", "issue-2", "issue-3"]);
});

test("a run queued for later is not claimed early, gate or not", () => {
  const d = db([["check-later", "check", "deploy", 2000], ["issue", "agent", "http", 10]]);
  assert.deepEqual(claimAll(d), ["issue"]);
});
