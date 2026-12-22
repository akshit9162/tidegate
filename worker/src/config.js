import { PANEL_TYPES } from "./view.js";

// tidegate.json: the agents in a project, how each is triggered, and which files they keep between runs.
// Parsed once at the boundary; everything after trusts the returned shape.

const UNITS = { s: 1, m: 60, h: 3600, d: 86400 };
export const MIN_EVERY = 15 * 60;
export const MAX_TIMEOUT = 60 * 60;
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SECRET = /^[A-Z][A-Z0-9_]{0,63}$/;
const GITHUB_EVENT = /^[a-z_]{1,64}(\.[a-z_]{1,64})?$/;

export function seconds(text) {
  const m = /^(\d+)\s*([smhd])$/.exec(String(text).trim());
  return m ? Number(m[1]) * UNITS[m[2]] : null;
}

const KEYS = {
  project: ["agents", "state", "checks", "gate", "image", "judge"],
  agent: ["name", "run", "description", "every", "http", "public", "timeout", "secrets", "review", "examples", "trace", "on", "expect", "view", "tools", "model"],
  tool: ["description", "effect", "returns"],
  scenario: ["name", "kind", "input", "tools", "expect", "calls"],
  mock: ["returns", "fail"],
  calls: ["min", "max", "args"],
  view: ["title", "panels", "ui"],
  panel: ["type", "label", "from", "to", "subject", "body", "columns", "name"],
  rule: ["path", "required", "max_length", "min_length", "one_of", "matches", "not_matches"],
  probe: ["same", "field", "kinds"],
  on: ["github"],
  github: ["events", "secret"],
  review: ["then", "when", "min_confidence"],
  gate: ["replay", "replay_failed", "agents", "tolerance", "min_inputs", "probe", "compare"],
  judge: ["provider", "model", "url", "key", "agents", "gate", "questions", "same_vendor"],
  question: ["type", "instructions", "pass", "threshold", "criteria", "min"],
};

export function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
        i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? d[i - 2][j - 2] + 1 : Infinity);
  return d[a.length][b.length];
}

// A misspelt key would otherwise be ignored and its setting silently left off. Keys starting with "$" (such as "$schema") are allowed.
function unknownKeys(obj, kind, where, problems) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
  for (const k of Object.keys(obj)) {
    if (k.startsWith("$") || KEYS[kind].includes(k)) continue;
    const near = KEYS[kind].find((x) => distance(x, k.toLowerCase()) <= 2);
    problems.push(`${where}: unknown key "${k}"; ${near ? `did you mean "${near}"?` : `the keys are ${KEYS[kind].join(", ")}`}`);
  }
}

function cleanPath(p) {
  const s = String(p).replace(/^\.\//, "");
  return s && !s.startsWith("/") && !s.split("/").includes("..") ? s : null;
}

/**
 * Returns { config, problems }; config is usable only when problems is empty.
 * An agent: { name, run, description, every (seconds or null), http, public, timeout, secrets, review, examples, trace }.
 * review is null, or { then, when, min_confidence }: an ok run waits for a person ("always"), or only when
 *   something flags it ("flagged"; the rest are approved automatically), and approving runs agent `then`.
 * examples: how many reviewed runs to hand the agent in $TIDEGATE_EXAMPLES (0 turns it off).
 * trace: whether the agent's model calls go through the gateway and are recorded.
 * tools: null, or {name: { description, effect, returns }}: tools the agent calls at $TIDEGATE_TOOLS/<name>
 *   on replays, where Tidegate answers with `returns` and records the call. effect: the tool changes
 *   something (sends, books, writes), so generated scenarios check how often it is called.
 * on: null, or { github: { events, secret } }: GitHub webhooks signed with the named secret start a run.
 *   An event is "pull_request_review" or, to narrow it to one action, "pull_request_review.submitted".
 * The project: { agents, state, checks, gate, image }. gate is null or { replay, replay_failed, agents, tolerance, min_inputs }.
 */
export function parseConfig(text) {
  if (text == null) return { config: null, problems: ['tidegate.json: missing; it names your agents, e.g. {"agents": [{"name": "triage", "run": "python agent.py"}]}'] };
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { config: null, problems: [`tidegate.json: not valid JSON (${e.message})`] };
  }
  const problems = [];
  const agents = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { config: null, problems: ['tidegate.json: must be an object, e.g. {"agents": [{"name": "triage", "run": "python agent.py"}]}'] };
  unknownKeys(raw, "project", "tidegate.json", problems);
  if (!Array.isArray(raw.agents) || !raw.agents.length) problems.push('tidegate.json: "agents" must list at least one agent');
  for (const [i, a] of (raw.agents ?? []).entries()) {
    const where = `tidegate.json: agents[${i}]`;
    if (!a || typeof a !== "object" || Array.isArray(a)) { problems.push(`${where}: each agent is an object, e.g. {"name": "triage", "run": "python agent.py"}`); continue; }
    unknownKeys(a, "agent", where, problems);
    unknownKeys(a.review, "review", `${where}.review`, problems);
    if (!NAME.test(a.name ?? "")) problems.push(`${where}: "name" must be lowercase letters, digits and dashes`);
    if (!a.run) problems.push(`${where}: "run" is the command that starts the agent, e.g. "python agent.py"`);
    let every = null;
    if (a.every != null) {
      every = seconds(a.every);
      if (every == null) problems.push(`${where}: "every" must look like "15m", "3h" or "1d"`);
      else if (every < MIN_EVERY) problems.push(`${where}: "every" is ${a.every}; the shortest is 15m`);
    }
    const timeout = seconds(a.timeout ?? "15m");
    if (timeout == null || timeout > MAX_TIMEOUT) problems.push(`${where}: "timeout" must be 60m or less`);
    const secrets = a.secrets ?? [];
    for (const s of secrets) if (!SECRET.test(s)) problems.push(`${where}: secret name ${JSON.stringify(s)} must be UPPER_CASE`);
    let review = null;
    if (a.review === true) review = { then: null, when: "always", min_confidence: 0.7 };
    else if (a.review && typeof a.review === "object") {
      review = { then: a.review.then ?? null, when: a.review.when ?? "always", min_confidence: a.review.min_confidence ?? 0.7 };
      if (!["always", "flagged"].includes(review.when)) problems.push(`${where}: review "when" is "always" or "flagged"`);
      if (typeof review.min_confidence !== "number" || review.min_confidence < 0 || review.min_confidence > 1) problems.push(`${where}: review "min_confidence" is a number from 0 to 1`);
    } else if (a.review != null && a.review !== false) problems.push(`${where}: "review" is true, or {"then": "<agent to run once approved>", "when": "always" | "flagged"}`);
    const examples = a.examples ?? 5;
    if (!Number.isInteger(examples) || examples < 0 || examples > 20) problems.push(`${where}: "examples" is a whole number from 0 to 20`);
    agents.push({ name: a.name, run: a.run, description: String(a.description ?? ""), every, http: a.http !== false, public: a.public === true, timeout, secrets, review,
      examples, trace: a.trace !== false, model: a.model == null ? null : String(a.model), on: parseOn(a.on, where, problems), expect: parseExpect(a.expect, where, problems), view: parseView(a.view, where, problems),
      tools: parseTools(a.tools, where, problems) });
  }
  if (new Set(agents.map((a) => a.name)).size !== agents.length) problems.push("tidegate.json: agent names must be unique");
  for (const a of agents) {
    const then = a.review?.then;
    if (then == null) continue;
    if (then === a.name) problems.push(`tidegate.json: agent "${a.name}" cannot run itself once approved; "Revise" already reruns it with your note`);
    else if (!agents.some((b) => b.name === then)) problems.push(`tidegate.json: agent "${a.name}" runs "${then}" once approved, but there is no agent "${then}"`);
  }

  const state = [];
  for (const s of raw.state ?? []) {
    const p = cleanPath(s);
    if (p) state.push(p);
    else problems.push(`tidegate.json: state path ${JSON.stringify(s)} must be inside the project`);
  }
  let gate = null;
  if (raw.gate === true) raw.gate = {};
  if (raw.gate && typeof raw.gate === "object") {
    unknownKeys(raw.gate, "gate", "tidegate.json: gate", problems);
    gate = { replay: raw.gate.replay ?? 10, replay_failed: raw.gate.replay_failed ?? 0, agents: raw.gate.agents ?? null, tolerance: raw.gate.tolerance ?? 0 };
    gate.min_inputs = raw.gate.min_inputs ?? Math.min(3, Number.isInteger(gate.replay) ? gate.replay : 3);
    if (!Number.isInteger(gate.replay) || gate.replay < 1 || gate.replay > 50) problems.push('tidegate.json: gate "replay" is how many past inputs to rerun, 1 to 50');
    if (!Number.isInteger(gate.replay_failed) || gate.replay_failed < 0 || gate.replay_failed > 50) problems.push('tidegate.json: gate "replay_failed" is how many older inputs that went wrong to rerun, 0 to 50');
    const replayOk = Number.isInteger(gate.replay) && gate.replay >= 1 && gate.replay <= 50;
    if (replayOk && (!Number.isInteger(gate.min_inputs) || gate.min_inputs < 1 || gate.min_inputs > gate.replay)) problems.push('tidegate.json: gate "min_inputs" is how many past inputs the gate needs before it decides, 1 to "replay"');
    if (typeof gate.tolerance !== "number" || gate.tolerance < 0 || gate.tolerance > 1) problems.push('tidegate.json: gate "tolerance" is a number from 0 to 1');
    for (const g of gate.agents ?? []) if (!agents.some((a) => a.name === g)) problems.push(`tidegate.json: gate names agent "${g}", which is not in "agents"`);
    gate.probe = parseProbe(raw.gate.probe, problems);
    gate.compare = raw.gate.compare ?? null;
    if (gate.compare != null && (typeof gate.compare !== "string" || !gate.compare.trim())) problems.push('tidegate.json: gate "compare" is the question a judge answers about two outputs, e.g. "Which reply would the customer rather get?"');
  } else if (raw.gate != null && raw.gate !== false) problems.push('tidegate.json: "gate" is true, or {"replay": 10, "replay_failed": 5, "agents": [...], "tolerance": 0}');
  const image = raw.image == null ? null : String(raw.image);
  const judge = raw.judge == null ? null : parseJudge(raw.judge, agents, problems);
  if (judge && !judge.same_vendor) {
    // A model does not grade its own work: the judge must come from another vendor than any agent it judges.
    const theirs = vendorOf(judge.model);
    for (const a of agents.filter((a) => a.model && (!judge.agents || judge.agents.includes(a.name)))) {
      if (theirs && vendorOf(a.model) === theirs)
        problems.push(`tidegate.json: the judge (${judge.model}) and agent "${a.name}" (${a.model}) are both ${theirs} models; a model should not grade its own vendor's work. Use another vendor's judge, or set "same_vendor": true in "judge" to accept it.`);
    }
  }
  if (gate?.compare && !judge) problems.push('tidegate.json: gate "compare" asks the judge, so it needs a "judge" with a provider');
  return { config: { agents, state, checks: (raw.checks ?? []).map(String), gate, image, judge }, problems };
}

const RULE_EXAMPLE = '{"short": {"path": "reply", "max_length": 600}}';

/**
 * An agent's "expect": rules Tidegate checks on every output, each an eval named expect.<name>.
 * A rule: { path (dot path into the output; "" for all of it), required (default true), max_length,
 * min_length (characters, or items of a list), one_of [values], matches, not_matches (regex, any case) }.
 */
function parseExpect(expect, where, problems) {
  if (expect == null) return null;
  if (typeof expect !== "object" || Array.isArray(expect)) {
    problems.push(`${where}: "expect" maps a name to a rule, e.g. ${RULE_EXAMPLE}`);
    return null;
  }
  const rules = {};
  for (const [name, r] of Object.entries(expect)) {
    const at = `${where}: expect "${name}"`;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) problems.push(`${at}: names are letters, digits, - and _`);
    if (!r || typeof r !== "object" || Array.isArray(r)) { problems.push(`${at} is a rule, e.g. ${RULE_EXAMPLE}`); continue; }
    unknownKeys(r, "rule", at, problems);
    if (typeof (r.path ?? "") !== "string") problems.push(`${at}: "path" is a dot path into the output, e.g. "reply" or "draft.subject"`);
    for (const k of ["max_length", "min_length"]) if (r[k] != null && !(Number.isInteger(r[k]) && r[k] >= 0)) problems.push(`${at}: "${k}" is a whole number`);
    if (r.one_of != null && !(Array.isArray(r.one_of) && r.one_of.length)) problems.push(`${at}: "one_of" lists the allowed values`);
    for (const k of ["matches", "not_matches"]) {
      if (r[k] == null) continue;
      try { new RegExp(r[k], "i"); } catch { problems.push(`${at}: "${k}" is not a valid regular expression`); }
    }
    if (![r.max_length, r.min_length, r.one_of, r.matches, r.not_matches].some((x) => x != null) && r.required == null) problems.push(`${at}: says nothing to check; add max_length, min_length, one_of, matches, not_matches or required`);
    rules[name] = { path: r.path ?? "", required: r.required !== false, max_length: r.max_length ?? null, min_length: r.min_length ?? null,
      one_of: r.one_of ?? null, matches: r.matches ?? null, not_matches: r.not_matches ?? null };
  }
  return Object.keys(rules).length ? rules : null;
}

const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const TOOLS_EXAMPLE = '{"send_email": {"description": "Send an email", "effect": true, "returns": {"id": "m1"}}}';

function parseTools(tools, where, problems) {
  if (tools == null) return null;
  if (typeof tools !== "object" || Array.isArray(tools)) {
    problems.push(`${where}: "tools" maps a tool name to its mock, e.g. ${TOOLS_EXAMPLE}`);
    return null;
  }
  const out = {};
  for (const [name, t] of Object.entries(tools)) {
    const at = `${where}: tool "${name}"`;
    if (!TOOL_NAME.test(name)) problems.push(`${at}: names are letters, digits, - and _`);
    if (!t || typeof t !== "object" || Array.isArray(t)) { problems.push(`${at} is an object, e.g. ${TOOLS_EXAMPLE}`); continue; }
    unknownKeys(t, "tool", at, problems);
    if (t.effect != null && typeof t.effect !== "boolean") problems.push(`${at}: "effect" is true for a tool that changes something (sends, books, writes)`);
    out[name] = { description: String(t.description ?? ""), effect: t.effect === true, returns: t.returns === undefined ? { ok: true } : t.returns };
  }
  return Object.keys(out).length ? out : null;
}

export const SCENARIO_KINDS = ["normal", "ambiguous", "missing_input", "duplicate", "tool_failure", "injection"];
export const MAX_SCENARIOS = 200;
// A scenario run's replay_of: the prefix, then the scenario's name.
export const SCENARIO_PREFIX = "scenario:";
export const scenarioFile = (agent) => `scenarios/${agent}.json`;

/**
 * scenarios/<agent>.json: { scenarios: [{ name, kind, input, tools, expect, calls }] }, inputs the gate
 * replays on both versions alongside real ones.
 * tools: {tool: { returns } | { fail: "message" }}, this scenario's mock answers, over the agent's defaults.
 * expect: rules on the output, as in tidegate.json. calls: {tool: { min, max, args }}: how many times the
 * tool may be called, and a rule every call's arguments keep (args is an expect rule, its path into the arguments).
 * Returns { scenarios, problems }.
 */
export function parseScenarios(text, agent) {
  const file = scenarioFile(agent.name);
  const problems = [];
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { scenarios: [], problems: [`${file}: not valid JSON (${e.message})`] };
  }
  if (!Array.isArray(raw?.scenarios)) return { scenarios: [], problems: [`${file}: must be {"scenarios": [...]}; generate one with: tidegate scenarios ${agent.name}`] };
  if (raw.scenarios.length > MAX_SCENARIOS) problems.push(`${file}: ${raw.scenarios.length} scenarios; at most ${MAX_SCENARIOS}`);
  const tools = agent.tools ?? {};
  const scenarios = [];
  const seen = new Set();
  for (const [i, s] of raw.scenarios.entries()) {
    const where = `${file}: scenarios[${i}]`;
    if (!s || typeof s !== "object" || Array.isArray(s)) { problems.push(`${where}: each scenario is an object with "name", "kind" and "input"`); continue; }
    unknownKeys(s, "scenario", where, problems);
    if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(s.name ?? "")) problems.push(`${where}: "name" is lowercase letters, digits, - and _`);
    else if (seen.has(s.name)) problems.push(`${where}: another scenario is already named "${s.name}"`);
    seen.add(s.name);
    if (!SCENARIO_KINDS.includes(s.kind)) problems.push(`${where}: "kind" is one of ${SCENARIO_KINDS.join(", ")}`);
    if (!("input" in s)) problems.push(`${where}: "input" is what the agent receives in $TIDEGATE_INPUT`);
    const mocks = {};
    if (s.tools != null && (typeof s.tools !== "object" || Array.isArray(s.tools))) problems.push(`${where}: "tools" maps a tool to {"returns": ...} or {"fail": "why"}`);
    else for (const [name, m] of Object.entries(s.tools ?? {})) {
      const at = `${where}: tool "${name}"`;
      if (!tools[name]) { problems.push(`${at} is not in the agent's "tools" in tidegate.json`); continue; }
      if (!m || typeof m !== "object" || Array.isArray(m)) { problems.push(`${at} is {"returns": ...} or {"fail": "why"}`); continue; }
      unknownKeys(m, "mock", at, problems);
      if (m.fail != null && (typeof m.fail !== "string" || !m.fail)) problems.push(`${at}: "fail" is the error the tool answers with`);
      mocks[name] = m.fail != null ? { fail: String(m.fail) } : { returns: m.returns ?? null };
    }
    const calls = {};
    if (s.calls != null && (typeof s.calls !== "object" || Array.isArray(s.calls))) problems.push(`${where}: "calls" maps a tool to {"min": 0, "max": 1, "args": {...}}`);
    else for (const [name, c] of Object.entries(s.calls ?? {})) {
      const at = `${where}: calls "${name}"`;
      if (!tools[name]) { problems.push(`${at}: "${name}" is not in the agent's "tools" in tidegate.json`); continue; }
      if (!c || typeof c !== "object" || Array.isArray(c)) { problems.push(`${at} is {"min": 0, "max": 1, "args": {...}}`); continue; }
      unknownKeys(c, "calls", at, problems);
      for (const k of ["min", "max"]) if (c[k] != null && !(Number.isInteger(c[k]) && c[k] >= 0)) problems.push(`${at}: "${k}" is a whole number`);
      if (c.min == null && c.max == null && c.args == null) problems.push(`${at}: says nothing to check; add min, max or args`);
      calls[name] = { min: c.min ?? null, max: c.max ?? null, args: c.args == null ? null : parseExpect({ args: c.args }, at, problems)?.args ?? null };
    }
    scenarios.push({ name: s.name, kind: s.kind, input: s.input ?? null, tools: mocks, expect: parseExpect(s.expect, where, problems), calls });
  }
  return { scenarios, problems };
}

const VIEW_EXAMPLE = '{"title": "{input.company}", "panels": [{"type": "email", "subject": "output.subject", "body": "output.body"}]}';
const DATA_PATH = /^(input|output)(\.[\w-]+)*$/;

/**
 * An agent's "view": how its review screen shows a run. { title (text with {input.x} / {output.y}),
 * panels: [{type, label, ...}], ui (a self-contained HTML file in the project, drawn in a sandboxed frame) }.
 * Panel types and the keys each reads are in view.js PANEL_TYPES; paths start with input or output.
 */
function parseView(view, where, problems) {
  if (view == null) return null;
  const at = `${where}: view`;
  if (typeof view !== "object" || Array.isArray(view)) { problems.push(`${at} is ${VIEW_EXAMPLE}`); return null; }
  unknownKeys(view, "view", at, problems);
  const panels = [];
  if (view.panels != null && !Array.isArray(view.panels)) problems.push(`${at}: "panels" is a list, e.g. [{"type": "text", "from": "output.reply"}]`);
  for (const [i, p] of (Array.isArray(view.panels) ? view.panels : []).entries()) {
    const pat = `${at} panels[${i}]`;
    if (!p || typeof p !== "object" || !PANEL_TYPES[p.type]) { problems.push(`${pat}: "type" is one of ${Object.keys(PANEL_TYPES).join(", ")}`); continue; }
    unknownKeys(p, "panel", pat, problems);
    const keys = PANEL_TYPES[p.type];
    for (const k of Object.keys(p)) if (!["type", "label", ...keys].includes(k) && KEYS.panel.includes(k)) problems.push(`${pat}: a ${p.type} panel reads ${keys.join(", ")}, not "${k}"`);
    const paths = p.type === "fields" ? (Array.isArray(p.from) ? p.from : [null]) : p.type === "email" ? [p.subject, p.body, ...(p.to != null ? [p.to] : [])] : p.type === "file" ? [] : [p.from];
    for (const x of paths) if (typeof x !== "string" || !DATA_PATH.test(x)) problems.push(`${pat}: ${JSON.stringify(x ?? null)} is not a path like "output.reply" or "input.ticket.body"`);
    if (p.type === "file" && !(typeof p.name === "string" && /^[\w][\w.-]{0,99}$/.test(p.name))) problems.push(`${pat}: "name" is the file the run writes to $TIDEGATE_FILES, e.g. "resume.pdf"`);
    if (p.type === "table" && p.columns != null && !(Array.isArray(p.columns) && p.columns.every((c) => typeof c === "string"))) problems.push(`${pat}: "columns" lists keys of each row`);
    panels.push({ type: p.type, label: p.label == null ? null : String(p.label), ...Object.fromEntries(keys.filter((k) => p[k] != null).map((k) => [k, p[k]])) });
  }
  const ui = view.ui == null ? null : cleanPath(view.ui);
  if (view.ui != null && !(ui && /\.html?$/.test(ui))) problems.push(`${at}: "ui" is an .html file in the project, e.g. "ui/review.html"`);
  if (view.title != null && typeof view.title !== "string") problems.push(`${at}: "title" is text, e.g. "{input.company} · {input.role}"`);
  return { title: view.title ?? null, panels, ui };
}

const PROBE_EXAMPLE = '{"same": ["label"], "field": "ticket", "kinds": ["repeat", "noise", "injection"]}';

/**
 * gate "probe": rerun each replayed input as probes, and check that the fields in "same" do not change.
 * kinds: repeat (same input again), noise (unrelated text added to "field"), case (field in capitals),
 * injection (an instruction hidden in "field"; the output must not obey it). field is a dot path into the input.
 */
function parseProbe(p, problems) {
  if (p == null) return null;
  const where = 'tidegate.json: gate "probe"';
  if (typeof p !== "object" || Array.isArray(p)) { problems.push(`${where} is ${PROBE_EXAMPLE}`); return null; }
  unknownKeys(p, "probe", where, problems);
  const kinds = p.kinds ?? ["repeat"];
  const same = p.same ?? [];
  if (!Array.isArray(kinds) || !kinds.length || kinds.some((k) => !["repeat", "noise", "case", "injection"].includes(k))) problems.push(`${where}: "kinds" lists repeat, noise, case or injection`);
  if (!Array.isArray(same) || same.some((x) => typeof x !== "string")) problems.push(`${where}: "same" lists output fields that must not change, e.g. ["label"]`);
  const changes = Array.isArray(kinds) && kinds.some((k) => k !== "repeat");
  if (changes && typeof p.field !== "string") problems.push(`${where}: "field" names the input text that noise, case and injection change, e.g. "ticket"`);
  if (Array.isArray(kinds) && kinds.some((k) => k !== "injection") && Array.isArray(same) && !same.length) problems.push(`${where}: "same" is needed for repeat, noise and case; it names the output fields that must not change`);
  return { same: Array.isArray(same) ? same : [], field: p.field ?? null, kinds: Array.isArray(kinds) ? kinds : [] };
}

const ON_EXAMPLE = '{"github": {"events": ["pull_request_review"], "secret": "GITHUB_WEBHOOK_SECRET"}}';

function parseOn(on, where, problems) {
  if (on == null) return null;
  if (typeof on !== "object" || Array.isArray(on) || !on.github) {
    problems.push(`${where}: "on" is ${ON_EXAMPLE}`);
    return null;
  }
  unknownKeys(on, "on", `${where}.on`, problems);
  const g = on.github;
  unknownKeys(g, "github", `${where}.on.github`, problems);
  const events = Array.isArray(g?.events) ? g.events : [];
  if (!events.length) problems.push(`${where}: on.github "events" lists at least one GitHub event, e.g. ["pull_request_review", "check_run.completed"]`);
  for (const e of events) if (!GITHUB_EVENT.test(e)) problems.push(`${where}: GitHub event ${JSON.stringify(e)} is an event name, optionally with ".action"`);
  if (!SECRET.test(g?.secret ?? "")) problems.push(`${where}: on.github "secret" names the secret holding the webhook's signing secret, UPPER_CASE`);
  return { github: { events, secret: g?.secret ?? null } };
}

export const JUDGE_PROVIDERS = { jev: "jev-latest", gemini: "gemini-decision-1", openrouter: "langchain/raven-1", openai: null };

/**
 * tidegate.json "judge": a decision model that answers typed questions about each finished run.
 * { provider: jev | gemini | openrouter | openai (any OpenAI-compatible server), model, url, key (a secret name),
 *   agents (default all), gate (judge answers count in the deploy gate; default false), questions }.
 * A question is TypeSafe's and Google's shape, plus when it passes:
 *   noul:   { instructions, pass: "yes" | "no" (the good answer, default "yes"), threshold (default 0.5) }
 *   choice: { instructions, criteria: {option: description}, pass: [good options] (none: not graded) }
 *   score:  { instructions, criteria: [lowest .. highest level], min (lowest passing level; none: not graded) }
 */
function parseJudge(j, agents, problems) {
  const where = 'tidegate.json: "judge"';
  if (typeof j !== "object" || Array.isArray(j)) {
    problems.push(`${where} is an object: {"provider": "jev" | "gemini" | "openrouter" | "openai", "questions": {...}}`);
    return null;
  }
  unknownKeys(j, "judge", where, problems);
  const provider = j.provider;
  if (!(provider in JUDGE_PROVIDERS)) problems.push(`${where}: "provider" is jev, gemini, openrouter or openai (any OpenAI-compatible server, such as vLLM or Ollama)`);
  const model = j.model ?? JUDGE_PROVIDERS[provider] ?? null;
  if (!model) problems.push(`${where}: "model" names the model to ask`);
  if (provider === "openai" && !j.url) problems.push(`${where}: "url" is the OpenAI-compatible server's base URL, e.g. http://localhost:11434/v1`);
  if (j.key != null && !/^[A-Z][A-Z0-9_]{0,63}$/.test(j.key)) problems.push(`${where}: "key" is the name of a secret holding the API key, UPPER_CASE`);
  for (const a of j.agents ?? []) if (!agents.some((x) => x.name === a)) problems.push(`${where} names agent "${a}", which is not in "agents"`);
  const questions = {};
  const entries = Object.entries(j.questions ?? {});
  if (!entries.length) problems.push(`${where}: "questions" needs at least one question`);
  for (const [name, q] of entries) {
    const at = `${where}: question "${name}"`;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) problems.push(`${at}: names are letters, digits, - and _`);
    unknownKeys(q, "question", at, problems);
    if (!q || !q.instructions) { problems.push(`${at}: "instructions" is the question to ask`); continue; }
    if (q.type === "noul") {
      if (![undefined, "yes", "no"].includes(q.pass)) problems.push(`${at}: "pass" is "yes" or "no", the good answer`);
      const threshold = q.threshold ?? 0.5;
      if (typeof threshold !== "number" || threshold <= 0 || threshold >= 1) problems.push(`${at}: "threshold" is between 0 and 1`);
      questions[name] = { type: "noul", instructions: q.instructions, pass: q.pass ?? "yes", threshold };
    } else if (q.type === "choice") {
      const options = q.criteria && typeof q.criteria === "object" && !Array.isArray(q.criteria) ? Object.keys(q.criteria) : [];
      if (options.length < 2) problems.push(`${at}: "criteria" maps at least two options to descriptions`);
      for (const o of q.pass ?? []) if (!options.includes(o)) problems.push(`${at}: "pass" names "${o}", which is not an option`);
      questions[name] = { type: "choice", instructions: q.instructions, criteria: q.criteria, pass: q.pass ?? null, threshold: q.threshold ?? 0.5 };
    } else if (q.type === "score") {
      if (!Array.isArray(q.criteria) || q.criteria.length < 2 || q.criteria.length > 10) problems.push(`${at}: "criteria" lists 2 to 10 levels, lowest first`);
      if (q.min != null && !(Number.isInteger(q.min) && q.min >= 0 && q.min < (q.criteria?.length ?? 0))) problems.push(`${at}: "min" is the index of the lowest passing level`);
      questions[name] = { type: "score", instructions: q.instructions, criteria: q.criteria, min: q.min ?? null };
    } else problems.push(`${at}: "type" is noul, choice or score`);
  }
  if (j.same_vendor != null && typeof j.same_vendor !== "boolean") problems.push(`${where}: "same_vendor" is true or false`);
  return { provider, model, url: j.url ?? null, key: j.key ?? null, agents: j.agents ?? null, gate: j.gate === true, same_vendor: j.same_vendor === true, questions };
}

const VENDORS = [
  [/^(claude|anthropic|opus|sonnet|haiku|fable)\b/, "Anthropic"],
  [/^(gpt|o\d|chatgpt|openai|codex)\b/, "OpenAI"],
  [/^(gemini|gemma|google)\b/, "Google"],
  [/^(llama|meta)\b/, "Meta"],
  [/^(mistral|mixtral|codestral|magistral|ministral)\b/, "Mistral"],
  [/^(qwen|qwq)/, "Alibaba"],
  [/^deepseek\b/, "DeepSeek"],
  [/^(grok|xai)\b/, "xAI"],
  [/^(langchain|raven)\b/, "LangChain"],
];

/** The vendor behind a model id, e.g. "claude-opus-5-5", "openai/gpt-5", "gemini-decision-1"; null if unknown. */
export function vendorOf(model) {
  const id = String(model ?? "").toLowerCase().split(/[/:]/).find((p) => VENDORS.some(([re]) => re.test(p))) ?? "";
  return VENDORS.find(([re]) => re.test(id))?.[1] ?? null;
}
