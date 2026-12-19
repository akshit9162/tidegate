// The improvement loop: measure each version, and replay old inputs on a candidate before it ships.
//
// Signals per version and agent, from what Tidegate already records:
//   - run outcome (ok / failed / timeout);
//   - the person's review: approved, revised or rejected; "approved first time" counts runs that were
//     not themselves a revision;
//   - evals the agent reports in its output as {"evals": {"name": true | 0.8 | {"pass": true, "score": 0.8}}}.
// Replays (trigger 'replay') are counted apart from live runs, so a candidate is compared on the same inputs.
import { compareTotals, editSize, probeInput, withExpect, withProbes, withScenario } from "./evals.js";
import { queueRun } from "./runner.js";
import { namesInVersion } from "./versions.js";
import { SCENARIO_PREFIX } from "./config.js";
import { HttpError, newId, now } from "./util.js";

const DECIDED = ["approved", "corrected", "revised", "rejected"];
const SOURCE_TRIGGERS = ["http", "manual", "schedule", "review", "github"];

/**
 * The run's output with the judge's graded answers added to its evals as judge.<question>, so flags,
 * the scorecard and the gate read one set of evals. An ungraded answer (no pass rule) is left out.
 */
export function withJudge(output, judge) {
  const results = judge && !judge.error ? judge.results : null;
  if (!results) return output;
  const extra = {};
  for (const [name, r] of Object.entries(results)) {
    if (r.pass == null && r.good == null) continue;
    extra[`judge.${name}`] = { ...(r.pass != null ? { pass: r.pass } : {}), ...(r.good != null ? { score: r.good } : {}) };
  }
  const base = output && typeof output === "object" && !Array.isArray(output) ? output : { value: output };
  return { ...base, evals: { ...(base.evals && typeof base.evals === "object" ? base.evals : {}), ...extra } };
}

/**
 * How often the judge agrees with the person: among runs both judged and decided by a person, the judge
 * "approves" when no graded answer failed, and the person approves only with approve (not correct,
 * revise or reject). Trust the judge in the gate only once this is high over enough runs.
 */
export function judgeAgreement(runs) {
  let n = 0, agree = 0;
  for (const r of runs) {
    if (!r.judge || r.judge.error || !DECIDED.includes(r.review)) continue;
    const judgeOk = Object.values(r.judge.results).every((x) => x.pass !== false);
    n++;
    if (judgeOk === (r.review === "approved")) agree++;
  }
  return { n, rate: rate(agree, n) };
}

/** How often a signal agrees with the outcome that arrived later (good or bad), over runs that have both. */
function outcomeAgreement(runs, says) {
  let n = 0, agree = 0;
  for (const r of runs) {
    const s = r.outcome == null ? null : says(r);
    if (s == null) continue;
    n++;
    if (s === (r.outcome === 1)) agree++;
  }
  return { n, rate: rate(agree, n) };
}

const judgeSays = (r) => (r.judge && !r.judge.error ? Object.values(r.judge.results).every((x) => x.pass !== false) : null);
const reviewSays = (r) => (DECIDED.includes(r.review) || r.review === "auto" ? ["approved", "auto"].includes(r.review) : null);

/** Mean of the edit sizes, or null; an approved run counts as 0 (taken as is). */
const meanEdit = (rs) => {
  const xs = rs.map((r) => r.edit).filter((x) => x != null);
  return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1000) / 1000 : null;
};

function evalEntries(output) {
  const evals = output && typeof output === "object" ? output.evals : null;
  if (!evals || typeof evals !== "object") return [];
  return Object.entries(evals).map(([name, v]) => {
    if (typeof v === "boolean") return [name, { pass: v }];
    if (typeof v === "number") return [name, { score: v }];
    if (v && typeof v === "object") return [name, { pass: typeof v.pass === "boolean" ? v.pass : undefined, score: typeof v.score === "number" ? v.score : undefined }];
    return [name, {}];
  });
}

const rate = (n, d) => (d ? Math.round((n / d) * 1000) / 1000 : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export function scorecard(runs) {
  const groups = new Map();
  for (const r of runs) {
    if (r.kind !== "agent" || ["queued", "running"].includes(r.status)) continue;
    const kind = r.trigger === "replay" ? "replay" : "live";
    const key = `${r.version}|${r.agent}|${kind}`;
    if (!groups.has(key)) groups.set(key, { version: r.version, agent: r.agent, kind, runs: [] });
    groups.get(key).runs.push(r);
  }
  return [...groups.values()].map(({ version, agent, kind, runs: rs }) => {
    const decided = rs.filter((r) => DECIDED.includes(r.review));
    const firsts = decided.filter((r) => r.trigger !== "review"); // not itself a revision
    const evals = {};
    for (const r of rs) {
      for (const [name, v] of evalEntries(r.output)) {
        const e = (evals[name] ??= { n: 0, passed: 0, judged: 0, scores: [] });
        e.n++;
        if (v.pass !== undefined) {
          e.judged++;
          if (v.pass) e.passed++;
        }
        if (v.score !== undefined) e.scores.push(v.score);
      }
    }
    return {
      version, agent, kind,
      runs: rs.length,
      ok_rate: rate(rs.filter((r) => r.status === "ok").length, rs.length),
      reviewed: decided.length,
      approved: decided.filter((r) => r.review === "approved").length,
      corrected: decided.filter((r) => r.review === "corrected").length,
      auto: rs.filter((r) => r.review === "auto").length,
      revised: decided.filter((r) => r.review === "revised").length,
      rejected: decided.filter((r) => r.review === "rejected").length,
      approval_rate: rate(decided.filter((r) => r.review === "approved").length, decided.length),
      approved_first_time: rate(firsts.filter((r) => r.review === "approved").length, firsts.length),
      waiting: rs.filter((r) => r.review === "waiting").length,
      median_seconds: median(rs.filter((r) => r.started_at && r.ended_at).map((r) => r.ended_at - r.started_at)),
      median_tokens: median(rs.filter((r) => r.tokens != null).map((r) => r.tokens)),
      judge_agreement: judgeAgreement(rs),
      edit: meanEdit(rs),
      outcomes: rs.filter((r) => r.outcome != null).length,
      outcome_good: rate(rs.filter((r) => r.outcome === 1).length, rs.filter((r) => r.outcome != null).length),
      judge_vs_outcome: outcomeAgreement(rs, judgeSays),
      review_vs_outcome: outcomeAgreement(rs, reviewSays),
      evals: Object.fromEntries(Object.entries(evals).map(([name, e]) => [name, {
        n: e.n, pass_rate: rate(e.passed, e.judged), mean: e.scores.length ? Math.round((e.scores.reduce((a, b) => a + b, 0) / e.scores.length) * 1000) / 1000 : null,
      }])),
    };
  });
}

export async function loadScorecard(env, project, agent) {
  const rows = (await env.DB.prepare(
    `SELECT r.kind, r.agent, r.trigger, r.version, r.status, r.output, r.review, r.corrected, r.parent, r.started_at, r.ended_at, r.judge, v.created_at AS version_at,
       (SELECT o.good FROM outcomes o WHERE o.run = r.id) AS outcome,
       (SELECT SUM(COALESCE(c.input_tokens, 0) + COALESCE(c.output_tokens, 0)) FROM calls c WHERE c.run = r.id) AS tokens
     FROM runs r JOIN versions v ON v.id = r.version WHERE r.project = ? AND r.gate IS NULL ${agent ? "AND r.agent = ?" : ""} ORDER BY r.queued_at DESC LIMIT 2000`,
  ).bind(...(agent ? [project, agent] : [project])).all()).results;
  const order = new Map(rows.map((r) => [r.version, r.version_at]));
  const rules = await expectRules(env, [...order.keys()]);
  return scorecard(rows.map((r) => {
    const judge = JSON.parse(r.judge ?? "null");
    const raw = r.output == null ? null : JSON.parse(r.output);
    const edit = r.review === "approved" ? 0 : r.review === "corrected" && r.corrected ? editSize(withoutEvals(raw), withoutEvals(JSON.parse(r.corrected))) : null;
    return { ...r, judge, edit, output: withExpect(withJudge(raw, judge), rules.get(r.version)?.[r.agent]) };
  }))
    .sort((a, b) => (order.get(b.version) ?? 0) - (order.get(a.version) ?? 0) || a.agent.localeCompare(b.agent) || a.kind.localeCompare(b.kind));
}

const withoutEvals = (o) => {
  if (!o || typeof o !== "object" || Array.isArray(o)) return o;
  const { evals: _e, confidence: _c, review: _r, ...rest } = o;
  return rest;
};

/** Each version's expect rules per agent: Map version -> {agent: rules}. A run is checked by its own version's rules. */
export async function expectRules(env, versions) {
  const out = new Map();
  for (const id of new Set(versions)) {
    const v = await env.DB.prepare("SELECT config FROM versions WHERE id = ?").bind(id).first();
    const agents = JSON.parse(v?.config ?? "{}").agents ?? [];
    out.set(id, Object.fromEntries(agents.filter((a) => a.expect).map((a) => [a.name, a.expect])));
  }
  return out;
}

async function sources(env, project, agent, n) {
  return (await env.DB.prepare(
    `SELECT id, input FROM runs WHERE project = ? AND agent = ? AND kind = 'agent' AND trigger IN (${SOURCE_TRIGGERS.map(() => "?").join(",")})
     AND parent IS NULL AND input IS NOT NULL AND status IN ('ok', 'failed', 'timeout') ORDER BY queued_at DESC LIMIT ?`,
  ).bind(project, agent, ...SOURCE_TRIGGERS, n).all()).results;
}

// A run that went wrong: it failed or timed out, a person did not approve it as it was, or an eval failed.
const wentWrong = (r) => ["failed", "timeout"].includes(r.status) || ["corrected", "revised", "rejected"].includes(r.review)
  || evalEntries(r.output).some(([, v]) => v.pass === false);

/** The agent's last `n` real inputs that went wrong, leaving out the runs in `skip`. */
async function failedSources(env, project, agent, n, skip) {
  const rows = (await env.DB.prepare(
    `SELECT id, input, status, review, output FROM runs WHERE project = ? AND agent = ? AND kind = 'agent' AND trigger IN (${SOURCE_TRIGGERS.map(() => "?").join(",")})
     AND parent IS NULL AND input IS NOT NULL AND status IN ('ok', 'failed', 'timeout') ORDER BY queued_at DESC LIMIT 500`,
  ).bind(project, agent, ...SOURCE_TRIGGERS).all()).results;
  return rows.filter((r) => !skip.has(r.id) && wentWrong({ ...r, output: r.output == null ? null : JSON.parse(r.output) })).slice(0, n);
}

/** Rerun the agent's last `last` real inputs on `version`. Returns the queued run ids. */
export async function replay(env, project, agent, version, last = 10) {
  const v = await env.DB.prepare("SELECT id, config FROM versions WHERE id = ? AND project = ? AND status = 'ready'").bind(version, project).first();
  if (!v) throw new HttpError(404, `${version} is not a ready version of ${project}; deploy it with --no-promote first`);
  if (!JSON.parse(v.config).agents.some((a) => a.name === agent)) throw new HttpError(404, `version ${version} has no agent ${agent}`);
  const found = await sources(env, project, agent, Math.min(Math.max(Number(last) || 10, 1), 50));
  if (!found.length) throw new HttpError(404, `${agent} has no finished runs with an input to replay`);
  const queued = [];
  for (const s of found) queued.push(await queueRun(env, { project, agent, version, trigger: "replay", input: JSON.parse(s.input), replayOf: s.id }));
  return queued;
}


// ---- the deploy gate ----
// A version deployed to go live, in a project whose tidegate.json has "gate", is not promoted straight away.
// Tidegate reruns the last `replay` real inputs of each gated agent on the candidate and on the live version
// side by side (runs tagged gate = candidate), and promotes only if the candidate is not worse on any
// agent: ok rate and each eval's pass rate and mean, within `tolerance`. Inputs are judged in groups, so a
// gain in one cannot hide a loss in another: recent inputs, older inputs that went wrong (`replay_failed`),
// and inputs a person pinned. Optional on top: probes (each recent input rerun as is or changed in a way
// that must not matter) and `compare` (a judge picks the better output of each pair). A blocked candidate
// stays ready and can still be promoted by hand.
//
// The verdict, versions.gate: { status: replaying | passed | blocked | insufficient_data, against, inputs,
//   runs, failed: [source run ids], pinned: [source run ids], probes: {probe run id: {kind, of}},
//   probe_same, tolerance, judge, compare: null | {instructions, run}, agents: [...] }.

async function pinnedSources(env, project, agent) {
  return (await env.DB.prepare(
    "SELECT r.id, r.input, (SELECT 1 FROM incidents i WHERE i.run = r.id) AS incident FROM pins p JOIN runs r ON r.id = p.run WHERE p.project = ? AND p.agent = ? AND r.input IS NOT NULL ORDER BY p.at DESC LIMIT 50",
  ).bind(project, agent).all()).results;
}

/**
 * Queue the gate's replays. Returns false when no gated agent exists in the live version (nothing to compare,
 * so the caller promotes). When a gated agent has fewer than `min_inputs` past inputs, the gate settles as
 * insufficient_data at once: the candidate stays ready and does not go live without a person promoting it.
 */
export async function startGate(env, project, candidate, config, production, scenarios = {}) {
  const live = await env.DB.prepare("SELECT config FROM versions WHERE id = ?").bind(production).first();
  const liveAgents = new Set(JSON.parse(live?.config ?? "{}").agents?.map((a) => a.name) ?? []);
  const names = (config.gate.agents ?? config.agents.map((a) => a.name)).filter((n) => liveAgents.has(n));
  if (!names.length) return false;
  const recentOf = {};
  for (const agent of names) recentOf[agent] = await sources(env, project, agent, config.gate.replay);
  const need = config.gate.min_inputs ?? Math.min(3, config.gate.replay);
  // Scenarios count as inputs, so a gate can decide before real traffic arrives.
  const short = names.filter((a) => recentOf[a].length + (scenarios[a]?.length ?? 0) < need);
  if (short.length) {
    await env.DB.prepare("UPDATE versions SET gate = ? WHERE id = ?").bind(JSON.stringify({
      status: "insufficient_data", against: production, min_inputs: need,
      agents: short.map((agent) => ({ agent, inputs: recentOf[agent].length + (scenarios[agent]?.length ?? 0) })),
    }), candidate).run();
    return true;
  }
  const probe = config.gate.probe;
  let queued = 0, inputs = 0;
  const failed = [], pinned = [], incidents = [], probes = {};
  for (const agent of names) {
    const pins = await pinnedSources(env, project, agent);
    const pinIds = new Set(pins.map((s) => s.id));
    const recent = recentOf[agent].filter((s) => !pinIds.has(s.id));
    const wrong = config.gate.replay_failed ? await failedSources(env, project, agent, config.gate.replay_failed, new Set([...recent, ...pins].map((s) => s.id))) : [];
    failed.push(...wrong.map((s) => s.id));
    pinned.push(...pins.map((s) => s.id));
    incidents.push(...pins.filter((s) => s.incident === 1).map((s) => s.id));
    const recentIds = new Set(recent.map((s) => s.id));
    for (const s of [...recent, ...wrong, ...pins]) {
      const input = JSON.parse(s.input);
      inputs++;
      for (const version of [candidate, production]) {
        const id = await queueRun(env, { project, agent, version, trigger: "replay", input, replayOf: s.id, gate: candidate });
        queued++;
        if (!probe || !recentIds.has(s.id)) continue;
        for (const kind of probe.kinds) {
          const changed = probeInput(kind, input, probe.field);
          if (changed == null) continue;
          const p = await queueRun(env, { project, agent, version, trigger: "replay", input: changed, replayOf: s.id, gate: candidate });
          probes[p] = { kind, of: id };
          queued++;
        }
      }
    }
    for (const sc of scenarios[agent] ?? []) {
      inputs++;
      for (const version of [candidate, production]) {
        await queueRun(env, { project, agent, version, trigger: "replay", input: sc.input, replayOf: SCENARIO_PREFIX + sc.name, gate: candidate });
        queued++;
      }
    }
  }
  // What the tools endpoint and the verdict need of each scenario; the input lives on its runs.
  const scenarioRules = Object.fromEntries(Object.entries(scenarios).filter(([a]) => names.includes(a))
    .map(([a, list]) => [a, Object.fromEntries(list.map(({ input: _i, name, ...rest }) => [name, rest]))]));
  await env.DB.prepare("UPDATE versions SET gate = ? WHERE id = ?").bind(JSON.stringify({
    status: "replaying", against: production, inputs, runs: queued, failed, pinned, incidents, probes, probe_same: probe?.same ?? [], scenarios: scenarioRules,
    tolerance: config.gate.tolerance, judge: config.judge?.gate === true,
    compare: config.gate.compare ? { instructions: config.gate.compare, run: null } : null,
  }), candidate).run();
  return true;
}

/**
 * Compare the candidate's gate replays with the live version's. Pure, so it is unit tested. Runs whose
 * replay_of is in `failed` or `pinned` are judged as their own groups. `compare` is the side-by-side
 * judge's result: { winners: [{agent, winner: cand | live | same}] } or { error }.
 */
export function judgeGate(runs, candidate, { tolerance = 0, failed = [], pinned = [], incidents = [], compare = null, defined = null } = {}) {
  const side = (rs) => {
    const card = scorecard(rs.map((r) => ({ ...r, kind: "agent", trigger: "live" })))[0];
    return card ? { runs: card.runs, ok_rate: card.ok_rate, evals: card.evals } : { runs: 0, ok_rate: null, evals: {} };
  };
  const below = (a, b) => a != null && b != null && a < b - tolerance;
  const judge = (rs, on) => {
    const cand = side(rs.filter((r) => r.version === candidate));
    const live = side(rs.filter((r) => r.version !== candidate));
    const worse = [];
    if (below(cand.ok_rate, live.ok_rate)) worse.push(`ok rate ${pctText(cand.ok_rate)} vs ${pctText(live.ok_rate)} live${on}`);
    // An eval the live version reports and the candidate stopped reporting counts as worse: dropping a
    // check must not be a way past the gate. When the candidate's files still name the eval, the check is
    // there and these inputs just never reached it (an agent reports some evals only on some paths), so
    // it is listed as not compared instead. `defined` is that set of names; without it, fail closed.
    const unreached = [];
    for (const name of Object.keys(live.evals)) {
      if (cand.evals[name]) continue;
      if (defined?.has(name)) unreached.push(name);
      else worse.push(`eval ${name} missing (live reports it)${on}`);
    }
    for (const [name, e] of Object.entries(cand.evals)) {
      const l = live.evals[name];
      if (!l) continue;
      if (below(e.pass_rate, l.pass_rate)) worse.push(`eval ${name} passes ${pctText(e.pass_rate)} vs ${pctText(l.pass_rate)} live${on}`);
      if (below(e.mean, l.mean)) worse.push(`eval ${name} averages ${e.mean} vs ${l.mean} live${on}`);
    }
    return { cand, live, worse, unreached };
  };
  const wrong = new Set(failed), pins = new Set(pinned), incidentSet = new Set(incidents);
  const agents = [];
  for (const agent of [...new Set(runs.map((r) => r.agent))].sort()) {
    const mine = runs.filter((r) => r.agent === agent);
    const isScenario = (r) => r.replay_of?.startsWith(SCENARIO_PREFIX);
    const recent = judge(mine.filter((r) => !wrong.has(r.replay_of) && !pins.has(r.replay_of) && !isScenario(r)), "");
    const entry = { agent, candidate: recent.cand, live: recent.live, worse: recent.worse };
    if (recent.unreached.length) entry.unreached = recent.unreached;
    const old = mine.filter((r) => wrong.has(r.replay_of));
    if (old.length) {
      const f = judge(old, " on inputs that went wrong before");
      const fixed = (pick) => old.filter((r) => pick(r.version) && !wentWrong(r)).length;
      entry.failed = { inputs: new Set(old.map((r) => r.replay_of)).size, fixed: fixed((v) => v === candidate), live_fixed: fixed((v) => v !== candidate) };
      entry.worse.push(...f.worse);
    }
    const pinnedRuns = mine.filter((r) => pins.has(r.replay_of));
    if (pinnedRuns.length) {
      entry.pinned = { inputs: new Set(pinnedRuns.map((r) => r.replay_of)).size };
      entry.worse.push(...judge(pinnedRuns, " on pinned inputs").worse);
    }
    // An incident is an input that went badly in production. The candidate catches it when its replay is
    // flagged for review or fails an eval; letting it through again blocks the gate, whatever the averages say.
    const incidentRuns = mine.filter((r) => incidentSet.has(r.replay_of) && r.version === candidate);
    if (incidentRuns.length) {
      const missed = incidentRuns.filter((r) => !caught(r)).map((r) => r.replay_of);
      entry.incidents = { inputs: incidentRuns.length, caught: incidentRuns.length - missed.length };
      for (const id of missed) entry.worse.push(`incident ${id} went through again: its replay was neither flagged nor failed an eval`);
    }
    const scenarioRuns = mine.filter(isScenario);
    if (scenarioRuns.length) {
      const passed = (pick) => scenarioRuns.filter((r) => pick(r.version) && !wentWrong(r)).length;
      entry.scenarios = { inputs: new Set(scenarioRuns.map((r) => r.replay_of)).size, passed: passed((v) => v === candidate), live_passed: passed((v) => v !== candidate) };
      entry.worse.push(...judge(scenarioRuns, " on scenarios").worse);
    }
    if (compare?.error) entry.worse.push(`the side-by-side judge could not answer: ${compare.error}`);
    else if (compare) {
      const t = compareTotals(compare.winners.filter((w) => w.agent === agent).map((w) => w.winner), tolerance);
      entry.compare = t;
      if (t.lost) entry.worse.push(`side by side, the judge preferred the live version on ${t.live} of ${t.pairs} inputs and this one on ${t.cand}`);
    }
    agents.push(entry);
  }
  return { status: agents.some((a) => a.worse.length) ? "blocked" : "passed", agents };
}

const pctText = (x) => (x == null ? "-" : `${Math.round(x * 100)}%`);

/** A replay caught an incident: sent for review, or an eval failed. A crash is not a catch. */
const caught = (r) => r.status === "ok" && (Boolean(r.flags && JSON.parse(r.flags).length) || evalEntries(r.output).some(([, v]) => v.pass === false));

/** The pairs the side-by-side judge compares: inputs where both versions' first replay finished ok. */
function comparePairs(runs, candidate, probes) {
  const firsts = runs.filter((r) => r.kind === "agent" && !probes[r.id] && r.status === "ok");
  const pairs = [];
  for (const c of firsts.filter((r) => r.version === candidate)) {
    const l = firsts.find((r) => r.version !== candidate && r.replay_of === c.replay_of && r.agent === c.agent);
    if (l) pairs.push({ agent: c.agent, replay_of: c.replay_of, input: JSON.parse(c.input ?? "null"), cand: withoutEvals(JSON.parse(c.output ?? "null")), live: withoutEvals(JSON.parse(l.output ?? "null")) });
  }
  return pairs;
}

/**
 * Settle every gate whose replays have all finished. Safe to call any number of times: each step is one
 * conditional UPDATE on the gate as read, so concurrent callers queue the comparison once and write the
 * verdict once, and promotion only moves production off the version the gate compared against, so a person
 * who promoted something else meanwhile is not overridden.
 */
export async function settleGates(env, only = null) {
  const open = (await env.DB.prepare(`SELECT id, project, gate FROM versions WHERE gate LIKE '%"status":"replaying"%' ${only ? "AND id = ?" : ""}`)
    .bind(...(only ? [only] : [])).all()).results;
  for (const v of open) {
    const runs = (await env.DB.prepare("SELECT id, kind, agent, version, status, input, output, judge, replay_of, flags FROM runs WHERE gate = ?").bind(v.id).all()).results;
    if (runs.some((r) => ["queued", "running"].includes(r.status))) continue;
    const gate = JSON.parse(v.gate);
    const probes = gate.probes ?? {};
    if (gate.compare && !gate.compare.run) {
      const pairs = comparePairs(runs, v.id, probes);
      const id = newId();
      const next = JSON.stringify({ ...gate, compare: { ...gate.compare, run: pairs.length ? id : "none" } });
      const won = await env.DB.prepare("UPDATE versions SET gate = ? WHERE id = ? AND gate = ?").bind(next, v.id, v.gate).run();
      if (won.meta.changes && pairs.length) {
        await env.DB.prepare("INSERT INTO runs (id, project, kind, trigger, version, status, input, queued_at, gate) VALUES (?, ?, 'compare', 'replay', ?, 'queued', ?, ?, ?)")
          .bind(id, v.project, v.id, JSON.stringify({ instructions: gate.compare.instructions, pairs }), now(), v.id).run();
      }
      if (won.meta.changes && !pairs.length) await settleGates(env, v.id);
      continue;
    }
    let compare = null;
    if (gate.compare) {
      const c = runs.find((r) => r.id === gate.compare.run);
      const out = c?.output ? JSON.parse(c.output) : null;
      compare = !c ? { winners: [] } : c.status === "ok" && out?.winners ? { winners: out.winners } : { error: out?.error ?? `the comparison run ${c.status}` };
    }
    // The judge's answers count only when tidegate.json asks ("judge": {"gate": true}).
    const outputOf = (r) => {
      const out = r.output == null ? null : JSON.parse(r.output);
      return gate.judge ? withJudge(out, JSON.parse(r.judge ?? "null")) : out;
    };
    const rules = await expectRules(env, [v.id, gate.against]);
    const callsOf = new Map();
    for (const c of (await env.DB.prepare("SELECT t.run, t.tool, t.args FROM tool_calls t JOIN runs r ON r.id = t.run WHERE r.gate = ? ORDER BY t.rowid").bind(v.id).all()).results) {
      if (!callsOf.has(c.run)) callsOf.set(c.run, []);
      callsOf.get(c.run).push({ tool: c.tool, args: JSON.parse(c.args ?? "null") });
    }
    const agentRuns = withProbes(runs.filter((r) => r.kind === "agent").map((r) => ({ ...r, output: outputOf(r) })), probes, gate.probe_same ?? [])
      .map((r) => ({ ...r, output: withExpect(r.output, rules.get(r.version)?.[r.agent]) }))
      .map((r) => {
        const sc = r.replay_of?.startsWith(SCENARIO_PREFIX) && gate.scenarios?.[r.agent]?.[r.replay_of.slice(SCENARIO_PREFIX.length)];
        return sc ? { ...r, output: withScenario(r.output, { name: r.replay_of.slice(SCENARIO_PREFIX.length), ...sc }, callsOf.get(r.id) ?? []) } : r;
      });
    const evalNames = [...new Set(agentRuns.filter((r) => r.version !== v.id).flatMap((r) => Object.keys(r.output?.evals ?? {})))];
    const defined = await namesInVersion(env, v.id, evalNames);
    const verdict = { ...gate, ...judgeGate(agentRuns, v.id, { tolerance: gate.tolerance ?? 0, failed: gate.failed ?? [], pinned: gate.pinned ?? [], incidents: gate.incidents ?? [], compare, defined }) };
    const won = await env.DB.prepare("UPDATE versions SET gate = ? WHERE id = ? AND gate = ?").bind(JSON.stringify(verdict), v.id, v.gate).run();
    if (won.meta.changes && verdict.status === "passed") {
      await env.DB.prepare("UPDATE projects SET production = ? WHERE name = ? AND production = ?").bind(v.id, v.project, gate.against).run();
    }
  }
}
