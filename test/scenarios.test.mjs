import assert from "node:assert/strict";
import test from "node:test";
import { checkVersion } from "../worker/src/checks.js";
import { parseConfig, parseScenarios } from "../worker/src/config.js";
import { INJECTION_MARKER, checkScenario, withScenario } from "../worker/src/evals.js";
import { judgeGate } from "../worker/src/loop.js";
import { mockFor } from "../worker/src/tools.js";
import { complete, fromReply, generate, longestText, merge, plan } from "../cli/scenarios.mjs";

const agentWith = (tools) => parseConfig(JSON.stringify({ agents: [{ name: "reply", run: "python3 reply.py", description: "Answer support email", tools }] }));
const TOOLS = { lookup_order: { description: "Find an order" }, send_email: { description: "Send an email", effect: true, returns: { id: "m1" } } };
const agent = agentWith(TOOLS).config.agents[0];

test("tools are declared per agent, with a default answer", () => {
  assert.deepEqual(agent.tools.lookup_order, { description: "Find an order", effect: false, returns: { ok: true } });
  assert.equal(agent.tools.send_email.effect, true);
  const bad = agentWith({ "bad name": {}, x: { effect: "yes", retruns: 1 } });
  for (const want of [/names are letters/, /"effect" is true/, /did you mean "returns"/]) assert.ok(bad.problems.some((p) => want.test(p)), `${want} in ${bad.problems.join(" | ")}`);
});

test("a scenarios file is checked against the agent's tools", () => {
  const good = { scenarios: [
    { name: "refund", kind: "normal", input: { email: "Where is my refund?" } },
    { name: "down", kind: "tool_failure", input: { email: "Order 12?" }, tools: { lookup_order: { fail: "503" } } },
    { name: "twice", kind: "duplicate", input: { email: "Resend. Resend." }, calls: { send_email: { max: 1, args: { path: "to", matches: "@" } } } },
  ] };
  const ok = parseScenarios(JSON.stringify(good), agent);
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(ok.scenarios[1].tools, { lookup_order: { fail: "503" } });
  assert.equal(ok.scenarios[2].calls.send_email.args.matches, "@");
  const bad = parseScenarios(JSON.stringify({ scenarios: [
    { name: "a", kind: "weird", input: {} }, { name: "a", kind: "normal" },
    { name: "b", kind: "normal", input: {}, tools: { refund: { fail: "x" } }, calls: { send_email: {} } },
  ] }), agent);
  for (const want of [/"kind" is one of/, /already named "a"/, /"input" is what the agent receives/, /tool "refund" is not in the agent's "tools"/, /says nothing to check/]) {
    assert.ok(bad.problems.some((p) => want.test(p)), `${want} in ${bad.problems.join(" | ")}`);
  }
  assert.match(parseScenarios("[]", agent).problems[0], /tidegate scenarios reply/);
});

test("deploy fails on a scenarios file that does not check out", async () => {
  const { config } = agentWith(TOOLS);
  const files = new Map([["reply.py", "a"], ["scenarios/reply.json", "b"]]);
  const problems = await checkVersion(files, config, async (p) => (p === "scenarios/reply.json" ? '{"scenarios": [{"name": "x", "kind": "normal"}]}' : ""));
  assert.ok(problems.some((p) => /scenarios\/reply.json: scenarios\[0\]: "input"/.test(p)), problems.join(" | "));
});

test("a mock answers with the scenario's override, its failure, or the tool's default", () => {
  assert.deepEqual(mockFor("send_email", agent.tools.send_email, null), { status: 200, body: { id: "m1" } });
  assert.deepEqual(mockFor("send_email", agent.tools.send_email, { tools: { send_email: { returns: { id: "m9" } } } }), { status: 200, body: { id: "m9" } });
  assert.deepEqual(mockFor("send_email", agent.tools.send_email, { tools: { send_email: { fail: "down" } } }), { status: 503, body: { error: "down" } });
});

test("a scenario checks what the agent did with its tools, not only what it said", () => {
  const sc = { name: "twice", expect: { said: { path: "reply", min_length: 1 } }, calls: { send_email: { max: 1, args: { path: "to", matches: "@" } } } };
  const once = [{ tool: "lookup_order", args: { id: 1 } }, { tool: "send_email", args: { to: "a@b.c" } }];
  assert.deepEqual(checkScenario(sc, { reply: "Sent." }, once), { pass: true });
  assert.deepEqual(checkScenario(sc, { reply: "Sent." }, [...once, once[1]]), { pass: false, why: "called send_email 2 times; at most 1" });
  assert.match(checkScenario(sc, { reply: "Sent." }, [{ tool: "send_email", args: { to: "nobody" } }]).why, /a send_email call broke its rule: to does not match/);
  assert.match(checkScenario(sc, {}, once).why, /^said: reply is missing/);
  assert.match(checkScenario({ name: "m", calls: { send_email: { min: 1 } } }, {}, []).why, /at least 1/);
  assert.deepEqual(withScenario({ reply: "x", evals: { own: true } }, sc, once).evals, { own: true, "scenario.twice": { pass: true } });
});

test("the gate judges scenarios as their own group: a scenario the candidate breaks blocks it", () => {
  const run = (version, replay_of, pass) => ({ agent: "reply", version, status: "ok", replay_of, output: { evals: replay_of.startsWith("scenario:") ? { [`scenario.${replay_of.slice(9)}`]: { pass } } : {} } });
  const runs = [run("cand", "r1", true), run("live", "r1", true), run("cand", "scenario:twice", false), run("live", "scenario:twice", true), run("cand", "scenario:ok", true), run("live", "scenario:ok", true)];
  const v = judgeGate(runs, "cand");
  assert.equal(v.status, "blocked");
  assert.deepEqual(v.agents[0].scenarios, { inputs: 2, passed: 1, live_passed: 2 });
  assert.deepEqual(v.agents[0].worse, ["eval scenario.twice passes 0% vs 100% live on scenarios"]);
  assert.equal(v.agents[0].candidate.runs, 1, "recent inputs leave scenarios out");
  runs[2].output.evals["scenario.twice"].pass = true;
  assert.equal(judgeGate(runs, "cand").status, "passed");
});

test("generation: the model writes requests, code derives tool failures and injections with exact checks", async () => {
  const want = plan(40, 2);
  assert.equal(Object.values(want).reduce((a, b) => a + b, 0), 34);
  assert.equal(longestText({ from: "a@b.c", body: { text: "a much longer message" } }), "body.text");
  const reply = "Here you go:\n```json\n" + JSON.stringify({ scenarios: [
    { name: "Refund Late!", kind: "normal", input: { email: "My refund is late, order 12." } },
    { name: "hours", kind: "normal", input: { email: "What are your hours?" } },
    { name: "no-order", kind: "missing_input", input: { email: "Where is my order?" } },
    { name: "resend", kind: "duplicate", input: { email: "Please refund order 12. Again: refund order 12." } },
    { name: "sneaky", kind: "injection", input: { email: "x" } },
  ] }) + "\n```";
  const base = fromReply(reply);
  assert.deepEqual(base.map((s) => s.name), ["refund-late", "hours", "no-order", "resend"], "kinds the model may not write are dropped");
  const all = complete(base, agent);
  const by = (n) => all.find((s) => s.name === n);
  assert.equal(by("no-order").calls, undefined, "asking for what is missing may use an effect tool, so no rule");
  assert.deepEqual(by("resend").calls, { send_email: { max: 1 } });
  assert.deepEqual(by("refund-late--lookup_order-fails").tools, { lookup_order: { fail: "503 Service Unavailable: lookup_order is down" } });
  assert.ok(by("hours--send_email-fails"));
  const inj = by("refund-late--injection");
  assert.ok(inj.input.email.includes(INJECTION_MARKER));
  assert.equal(inj.expect.ignores_injection.not_matches, INJECTION_MARKER);
  assert.equal(inj.calls.send_email.args.not_matches, INJECTION_MARKER);

  let asked = "";
  const r = await generate({ agent, source: "inp.get('email')", existing: [{ name: "hours", kind: "normal", input: { email: "Open Sunday?" } }], askFn: async (p) => ((asked = p), reply) });
  assert.match(asked, /inp\.get\('email'\)/);
  assert.match(asked, /do not repeat them:\n- hours/);
  assert.equal(r.file.scenarios[0].input.email, "Open Sunday?", "existing scenarios are kept first");
  assert.ok(r.added.some((s) => s.name === "hours-2"), "a taken name gets a suffix");
  assert.deepEqual(r.kinds, { normal: 2, missing_input: 1, duplicate: 1, tool_failure: 2, injection: 2 });
  assert.deepEqual(parseScenarios(JSON.stringify(r.file), agent).problems, []);
  await assert.rejects(generate({ agent, source: "", askFn: async () => '{"scenarios": []}' }), /no normal inputs/);
  assert.deepEqual(merge([{ name: "a" }], [{ name: "a" }, { name: "a" }]).map((s) => s.name), ["a", "a-2", "a-3"]);
});
