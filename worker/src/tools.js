// Mock tools: on a replay, an agent with "tools" in tidegate.json calls POST $TIDEGATE_TOOLS/<tool> with the
// arguments as JSON. Tidegate records the call and answers with the scenario's mock for that tool, else the
// agent's default `returns`; a mock with `fail` answers 503 {"error": ...}. Nothing reaches a real system,
// and the gate checks the recorded calls against each scenario's "calls" rules.
import { SCENARIO_PREFIX } from "./config.js";
import { versionMeta } from "./versions.js";
import { HttpError, json, newId, now, sha256 } from "./util.js";

const MAX_ARGS = 64 * 1024;

/** The answer a tool call gets: the scenario's mock if it has one for the tool, else the tool's default. */
export function mockFor(tool, declared, scenario) {
  const m = scenario?.tools?.[tool];
  if (m?.fail != null) return { status: 503, body: { error: m.fail } };
  return { status: 200, body: m && "returns" in m ? m.returns : declared.returns };
}

export async function toolCall(request, env, token, tool) {
  if (request.method !== "POST") throw new HttpError(405, `call a tool with POST $TIDEGATE_TOOLS/${tool} and the arguments as JSON`);
  const run = await env.DB.prepare("SELECT id, project, agent, version, gate, replay_of FROM runs WHERE trace_token = ? AND status = 'running' AND trigger = 'replay'")
    .bind(await sha256(token)).first();
  if (!run) throw new HttpError(401, "this tools address belongs to a replay that is not running");
  const { config } = await versionMeta(env, run.version);
  const declared = config.agents.find((a) => a.name === run.agent)?.tools?.[tool];
  if (!declared) throw new HttpError(404, `${run.agent} has no tool "${tool}" in tidegate.json`);
  const text = await request.text();
  if (text.length > MAX_ARGS) throw new HttpError(413, `tool arguments are at most ${MAX_ARGS} bytes`);
  let args = null;
  try {
    args = text ? JSON.parse(text) : null;
  } catch {
    throw new HttpError(400, "tool arguments must be JSON");
  }
  let scenario = null;
  if (run.gate && run.replay_of?.startsWith(SCENARIO_PREFIX)) {
    const g = await env.DB.prepare("SELECT gate FROM versions WHERE id = ?").bind(run.gate).first();
    scenario = JSON.parse(g?.gate ?? "{}").scenarios?.[run.agent]?.[run.replay_of.slice(SCENARIO_PREFIX.length)] ?? null;
  }
  const answer = mockFor(tool, declared, scenario);
  await env.DB.prepare("INSERT INTO tool_calls (id, run, tool, args, status, at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(newId(), run.id, tool, JSON.stringify(args), answer.status, now()).run();
  return json(answer.body, answer.status);
}
