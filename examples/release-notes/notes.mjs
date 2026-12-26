// Turns a list of commit messages into release notes. With ANTHROPIC_API_KEY set it asks Claude through the
// HTTP API (ANTHROPIC_BASE_URL is honoured, so Tidegate's gateway records the call); without a key it lists
// the commits, so the example runs anywhere. No framework, no dependencies: node notes.mjs.
import { readFileSync, writeFileSync } from "node:fs";

export const notesFromTemplate = (commits) => commits.map((c) => `- ${c}`).join("\n");

/** One eval: every #123 in the notes must come from the commits. A model that invents issue numbers fails it. */
export function evals(notes, commits) {
  const known = new Set(commits.join("\n").match(/#\d+/g) ?? []);
  return { no_new_issue_numbers: (notes.match(/#\d+/g) ?? []).every((n) => known.has(n)) };
}

async function askClaude(prompt, env) {
  const res = await fetch(`${env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com"}/v1/messages`, {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env.NOTES_MODEL ?? "claude-haiku-5-5", max_tokens: 600, messages: [{ role: "user", content: prompt }] }),
  });
  if (!res.ok) throw new Error(`model call failed: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()).content[0].text.trim();
}

/** The agent: input {"commits": [...]} to output {title, summary, notes, confidence, evals}. */
export async function run(input, env, model = (prompt) => askClaude(prompt, env)) {
  const commits = Array.isArray(input?.commits) ? input.commits.map(String) : [];
  if (!commits.length) return { title: "No commits", summary: "No commits were sent.", notes: "No commits were sent.", confidence: 1, evals: { no_new_issue_numbers: true } };
  const notes = env.ANTHROPIC_API_KEY
    ? await model(`Write short release notes for users from these commits, one bullet each, grouped as Added/Fixed/Changed where it fits. Skip dependency bumps. Never add an issue number that is not in a commit.\n\n${commits.join("\n")}`)
    : notesFromTemplate(commits);
  const e = evals(notes, commits);
  return { title: `Release notes for ${commits.length} commits`, summary: notes, notes, confidence: Object.values(e).every(Boolean) ? 0.9 : 0.3, evals: e };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const input = JSON.parse(readFileSync(process.env.TIDEGATE_INPUT, "utf8"));
  writeFileSync(process.env.TIDEGATE_OUTPUT, JSON.stringify(await run(input, process.env)));
}
