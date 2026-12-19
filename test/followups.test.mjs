import assert from "node:assert/strict";
import test from "node:test";
import { parseConfig, vendorOf } from "../worker/src/config.js";
import { judgeGate } from "../worker/src/loop.js";
import { outcomeReport } from "../worker/src/runner.js";

const conf = (agentModel, judge) => JSON.stringify({
  agents: [{ name: "fix", run: "node fix.mjs", model: agentModel }],
  judge: { provider: "openai", url: "http://localhost:11434/v1", questions: { kind: { type: "noul", instructions: "Is the reply kind?" } }, ...judge },
});

test("vendorOf names the vendor behind common model ids, and null when it can't tell", () => {
  assert.deepEqual(["claude-opus-5-5", "openrouter:openai/gpt-5", "o3", "gemini-decision-1", "qwen3-32b", "jev-latest"].map(vendorOf),
    ["Anthropic", "OpenAI", "OpenAI", "Google", "Alibaba", null]);
});

test("a judge from the same vendor as the agent it grades is refused unless same_vendor says so", () => {
  const same = parseConfig(conf("claude-opus-5-5", { model: "claude-sonnet-5-5" }));
  assert.ok(same.problems.some((p) => /both Anthropic models; a model should not grade its own vendor's work/.test(p)), same.problems.join("\n"));
  assert.deepEqual(parseConfig(conf("claude-opus-5-5", { model: "gpt-5.1" })).problems, []);
  assert.deepEqual(parseConfig(conf("claude-opus-5-5", { model: "claude-sonnet-5-5", same_vendor: true })).problems, []);
  assert.deepEqual(parseConfig(conf(undefined, { model: "claude-sonnet-5-5" })).problems, [], "an agent that names no model is not checked");
});

test("an incident blocks the gate unless the candidate flags it or fails an eval on it", () => {
  const r = (version, replay_of, extra = {}) => ({ agent: "a", version, status: "ok", replay_of, output: {}, ...extra });
  const base = [r("cand", "s"), r("live", "s"), r("live", "inc")];
  const missed = judgeGate([...base, r("cand", "inc")], "cand", { pinned: ["inc"], incidents: ["inc"] });
  assert.equal(missed.status, "blocked");
  assert.deepEqual(missed.agents[0].incidents, { inputs: 1, caught: 0 });
  assert.match(missed.agents[0].worse.join("\n"), /incident inc went through again/);
  const flagged = judgeGate([...base, r("cand", "inc", { flags: JSON.stringify(["low confidence"]) })], "cand", { pinned: ["inc"], incidents: ["inc"] });
  assert.deepEqual(flagged.agents[0].incidents, { inputs: 1, caught: 1 });
  assert.ok(!flagged.agents[0].worse.some((w) => w.startsWith("incident")));
  const evalFailed = judgeGate([...base, r("cand", "inc", { output: { evals: { tests_pass: false } } })], "cand", { pinned: ["inc"], incidents: ["inc"] });
  assert.equal(evalFailed.agents[0].incidents.caught, 1);
  const crashed = judgeGate([...base, r("cand", "inc", { status: "failed" })], "cand", { pinned: ["inc"], incidents: ["inc"] });
  assert.equal(crashed.agents[0].incidents.caught, 0, "a crash is not a catch");
});

test("a follow-up's outcome report is read strictly", () => {
  assert.deepEqual(outcomeReport({ outcome: { good: true, note: "CI green on abc123" } }), { good: true, note: "CI green on abc123" });
  assert.deepEqual(outcomeReport({ outcome: { good: false } }), { good: false, note: "" });
  assert.equal(outcomeReport({ answer: 1 }), null);
  for (const bad of [{ good: "yes" }, true, [1]]) assert.match(outcomeReport({ outcome: bad }).problem, /was ignored/);
});
