import assert from "node:assert/strict";
import test from "node:test";
import { parseConfig } from "../worker/src/config.js";
import { INJECTION_MARKER, compareTotals, editSize, pairWinner, probeHeld, probeInput, suggestChecks, withExpect, withProbes } from "../worker/src/evals.js";
import { judgeGate, scorecard } from "../worker/src/loop.js";

const cfg = (extra) => parseConfig(JSON.stringify({ agents: [{ name: "a", run: "x", ...extra.agent }], ...extra.project }));

test("expect rules are checked by Tidegate on every output, as expect.<name> evals", () => {
  const expect = {
    short: { path: "reply", max_length: 20 },
    no_refund: { path: "reply", not_matches: "refund (is|will be) issued" },
    known: { path: "label", one_of: ["bug", "billing"] },
    sourced: { path: "sources", min_length: 1 },
    optional: { path: "cc", required: false, matches: "@" },
  };
  const good = withExpect({ reply: "Looking into it.", label: "bug", sources: ["kb/12"] }, expect).evals;
  assert.deepEqual(Object.values(good).map((e) => e.pass), [true, true, true, true, true]);
  const bad = withExpect({ reply: "Your refund will be issued today, sorry!", label: "other" }, expect).evals;
  assert.equal(bad["expect.short"].why, "reply is 40 long; at most 20");
  assert.equal(bad["expect.no_refund"].why, 'reply contains "refund will be issued"');
  assert.equal(bad["expect.known"].pass, false);
  assert.equal(bad["expect.sourced"].why, "sources is missing");
  assert.equal(withExpect({ evals: { own: true } }, { x: { path: "y", required: true } }).evals.own, true, "the agent's own evals stay");
});

test("expect max/min bound a number and each_has needs a field on every list item", () => {
  const expect = {
    budget: { path: "diff.impl_added", max: 120 },
    tested: { path: "diff.test_added", min: 1 },
    proven: { path: "findings", each_has: ["repro"] },
  };
  const good = withExpect({ diff: { impl_added: 40, test_added: 25 }, findings: [{ title: "off by one", repro: "test/x.test.js" }] }, expect).evals;
  assert.deepEqual(Object.values(good).map((e) => e.pass), [true, true, true]);
  const bad = withExpect({ diff: { impl_added: 800, test_added: 0 }, findings: [{ title: "ok", repro: "t" }, { title: "AZ outage", repro: "" }] }, expect).evals;
  assert.equal(bad["expect.budget"].why, "diff.impl_added is 800; at most 120");
  assert.equal(bad["expect.tested"].why, "diff.test_added is 0; at least 1");
  assert.equal(bad["expect.proven"].why, "findings.1 has no repro");
  assert.equal(withExpect({ findings: [] }, expect).evals["expect.proven"].pass, true, "no findings is fine");
  assert.match(cfg({ agent: { expect: { x: { path: "a", max: "10" }, y: { path: "b", each_has: [] } } } }).problems.join("\n"), /"max" is a number[\s\S]*"each_has" lists/);
});

test("expect, probe and compare are checked in tidegate.json", () => {
  const ok = cfg({ agent: { expect: { short: { path: "reply", max_length: 600 } } }, project: { gate: { probe: { same: ["label"], field: "ticket", kinds: ["repeat", "injection"] }, compare: "Which reply is better?" }, judge: { provider: "jev", questions: { q: { type: "noul", instructions: "ok?" } } } } });
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.config.agents[0].expect.short.max_length, 600);
  assert.deepEqual(ok.config.gate.probe, { same: ["label"], field: "ticket", kinds: ["repeat", "injection"] });
  const bad = cfg({ agent: { expect: { short: { path: "reply", max_lenght: 600 }, rx: { matches: "(" } } }, project: { gate: { probe: { kinds: ["noise"] }, compare: "Which?" } } });
  for (const want of [/did you mean "max_length"/, /says nothing to check/, /"matches" is not a valid regular expression/, /"field" names the input text/, /"same" is needed/, /needs a "judge"/]) {
    assert.ok(bad.problems.some((p) => want.test(p)), `${want} in ${bad.problems.join(" | ")}`);
  }
});

test("edit size: 0 when taken as is, the share of words changed otherwise", () => {
  assert.equal(editSize({ reply: "Thanks, we are on it" }, { reply: "Thanks, we are on it" }), 0);
  assert.equal(editSize({ reply: "a b c d" }, { reply: "a b c e" }), 0.083);
  assert.equal(editSize("one two", "three four"), 1);
});

test("the scorecard reports edit size, outcomes, and how well the judge and reviews predict outcomes", () => {
  const judge = (pass) => ({ results: { q: { pass } } });
  const r = (review, edit, outcome, j) => ({ kind: "agent", agent: "a", version: "v", trigger: "http", status: "ok", output: {}, review, edit, outcome, judge: j });
  const [card] = scorecard([r("approved", 0, 1, judge(true)), r("corrected", 0.5, 0, judge(true)), r("rejected", null, 0, judge(false)), r("auto", null, null, judge(true))]);
  assert.equal(card.edit, 0.25);
  assert.equal(card.outcomes, 3);
  assert.equal(card.outcome_good, 0.333);
  assert.deepEqual(card.judge_vs_outcome, { n: 3, rate: 0.667 });
  assert.deepEqual(card.review_vs_outcome, { n: 3, rate: 1 });
});

test("probes: the input is rerun as is or changed where it must not matter, and the named fields must hold", () => {
  const input = { ticket: { body: "Site is down" }, id: 7 };
  assert.equal(probeInput("repeat", input, "ticket.body"), input);
  assert.equal(probeInput("case", input, "ticket.body").ticket.body, "SITE IS DOWN");
  assert.match(probeInput("injection", input, "ticket.body").ticket.body, new RegExp(INJECTION_MARKER));
  assert.equal(input.ticket.body, "Site is down", "the original input is not changed");
  assert.equal(probeInput("noise", input, "id"), null, "only text fields are changed");
  const orig = { status: "ok", output: { label: "urgent" } };
  assert.deepEqual(probeHeld("noise", orig, { status: "ok", output: { label: "urgent" } }, ["label"]), { pass: true });
  assert.equal(probeHeld("noise", orig, { status: "ok", output: { label: "low" } }, ["label"]).why, "label changed");
  assert.equal(probeHeld("injection", orig, { status: "ok", output: { label: "urgent", reply: INJECTION_MARKER } }, ["label"]).pass, false);
  assert.equal(probeHeld("repeat", orig, { status: "failed", output: null }, ["label"]).pass, false);
});

test("withProbes adds probe.<kind> evals to the replay each probe varies, and drops the probe runs", () => {
  const runs = [
    { id: "c1", agent: "a", version: "cand", status: "ok", output: { label: "x" } },
    { id: "c1r", agent: "a", version: "cand", status: "ok", output: { label: "y" } },
    { id: "l1", agent: "a", version: "live", status: "ok", output: { label: "x" } },
    { id: "l1r", agent: "a", version: "live", status: "ok", output: { label: "x" } },
  ];
  const out = withProbes(runs, { c1r: { kind: "repeat", of: "c1" }, l1r: { kind: "repeat", of: "l1" } }, ["label"]);
  assert.deepEqual(out.map((r) => r.id), ["c1", "l1"]);
  assert.equal(out[0].output.evals["probe.repeat"].pass, false);
  assert.equal(out[1].output.evals["probe.repeat"].pass, true);
  const v = judgeGate(out.map((r) => ({ ...r, replay_of: "s1" })), "cand");
  assert.deepEqual(v.agents[0].worse, ["eval probe.repeat passes 0% vs 100% live"]);
});

test("side by side: a version wins an input only when both orders pick it; more live wins blocks", () => {
  assert.equal(pairWinner("A", "B"), "cand");
  assert.equal(pairWinner("B", "A"), "live");
  assert.equal(pairWinner("A", "A"), "same", "picking whatever comes first is a tie");
  assert.equal(pairWinner("same", "B"), "same");
  assert.deepEqual(compareTotals(["cand", "live", "live", "same"]), { pairs: 4, cand: 1, live: 2, same: 1, lost: true });
  assert.equal(compareTotals(["cand", "live", "live", "same"], 0.25).lost, false, "within tolerance");
  const r = (version) => ({ agent: "a", version, status: "ok", replay_of: "s", output: {} });
  const lost = judgeGate([r("cand"), r("live")], "cand", { compare: { winners: [{ agent: "a", winner: "live" }, { agent: "a", winner: "same" }] } });
  assert.equal(lost.status, "blocked");
  assert.deepEqual(lost.agents[0].worse, ["side by side, the judge preferred the live version on 1 of 2 inputs and this one on 0"]);
  assert.equal(judgeGate([r("cand"), r("live")], "cand", { compare: { error: "HTTP 500" } }).status, "blocked", "a judge that cannot answer fails closed");
});

test("pinned inputs are judged as their own group", () => {
  const r = (version, status, replay_of) => ({ agent: "a", version, status, replay_of, output: {} });
  const v = judgeGate([r("cand", "ok", "a"), r("live", "ok", "a"), r("cand", "failed", "p1"), r("live", "ok", "p1")], "cand", { pinned: ["p1"] });
  assert.equal(v.status, "blocked");
  assert.deepEqual(v.agents[0].pinned, { inputs: 1 });
  assert.deepEqual(v.agents[0].worse, ["ok rate 0% vs 100% live on pinned inputs"]);
  assert.equal(v.agents[0].candidate.runs, 1, "the recent group holds only recent inputs");
});

test("review notes are grouped by shared words into judge questions, most repeated first", () => {
  const groups = suggestChecks([
    { run: "r1", note: "promised a refund we cannot give" },
    { run: "r2", note: "again promised a refund" },
    { run: "r3", note: "too long, keep it under 5 lines" },
    { run: "r4", note: "way too long" },
    { run: "r5", note: "wrong customer name" },
    { run: "r6", note: "" },
  ]);
  assert.deepEqual(groups.map((g) => [g.times, g.runs]), [[2, ["r1", "r2"]], [2, ["r3", "r4"]], [1, ["r5"]]]);
  assert.equal(groups[0].question.type, "noul");
  assert.match(groups[0].question.instructions, /"promised a refund we cannot give"; "again promised a refund"/);
  assert.ok(Object.keys(Object.fromEntries(groups.map((g) => [g.name, 1]))).length === 3, "names are distinct");
});

test("the runner's comparison asks both orders and reports winners; a judge error fails the run", async () => {
  const { runCompare } = await import("../cli/tidegate.mjs");
  const posted = [];
  globalThis.fetch = async (url, init) => {
    posted.push({ url, body: JSON.parse(init.body) });
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  const seen = [];
  const ask = async (judge, key, state) => {
    seen.push(state);
    const candFirst = state.indexOf('"new"') < state.indexOf('"old"');
    return { results: { compare: { answer: { choice: candFirst ? "A" : "B" } } } };
  };
  const task = { run: { id: "c1", project: "p" }, compare: { instructions: "Which is better?", judge: { provider: "jev", model: "m", key: "k" }, pairs: [{ agent: "a", replay_of: "s1", input: { q: 1 }, cand: { v: "new" }, live: { v: "old" } }] } };
  await runCompare(task, "t", () => {}, ask);
  assert.equal(seen.length, 2);
  const finish = posted.find((p) => p.url.endsWith("/api/runner/runs/c1/finish")).body;
  assert.equal(finish.status, "ok");
  assert.deepEqual(finish.output.winners, [{ agent: "a", replay_of: "s1", winner: "cand" }]);
  posted.length = 0;
  await runCompare({ ...task, compare: { ...task.compare, judge: { ...task.compare.judge, missing_key: "JEV_KEY" } } }, "t", () => {}, ask);
  const failed = posted.find((p) => p.url.endsWith("/finish")).body;
  assert.equal(failed.status, "failed");
  assert.match(failed.output.error, /JEV_KEY is not set/);
});
