// `tidegate init [python|node]`: a starter project that deploys as written. One agent that reads
// $TIDEGATE_INPUT and writes $TIDEGATE_OUTPUT, one eval it reports, and a test that `checks` runs.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const README = (run, check) => `# My agent

\`tidegate deploy\` uploads this folder. It goes live when \`${check}\` passes.

Try it before deploying:

    echo '{"text": "where is my order?"}' > in.json
    TIDEGATE_INPUT=in.json TIDEGATE_OUTPUT=out.json ${run} && cat out.json

Then \`tidegate invoke agent '{"text": "hi"}'\`. To call a model, read your key from a secret
(\`"secrets": ["ANTHROPIC_API_KEY"]\` in tidegate.json, then \`tidegate secret set ANTHROPIC_API_KEY\`)
and keep the template answer as the fallback, as examples/support-reply in the Tidegate repo does.
`;

const PYTHON = {
  run: "python3 agent.py",
  check: "python3 -m unittest discover -s tests -q",
  files: {
    "agent.py": `# Reads the input, writes the output. Replace answer() with your agent; keep evals() honest.
import json, os


def answer(text):
    return f"You asked: {text}" if text else 'Send {"text": "..."} and I will answer.'


def evals(reply):
    return {"short": len(reply) < 400}


if __name__ == "__main__":
    inp = json.load(open(os.environ["TIDEGATE_INPUT"])) or {}
    text = inp if isinstance(inp, str) else str(inp.get("text", ""))
    reply = answer(text)
    json.dump({"title": text[:60] or "No text", "summary": reply, "reply": reply, "evals": evals(reply)},
              open(os.environ["TIDEGATE_OUTPUT"], "w"))
`,
    "tests/test_agent.py": `import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from agent import answer, evals


class Agent(unittest.TestCase):
    def test_answers_the_text(self):
        self.assertIn("where is my order", answer("where is my order?"))

    def test_a_long_reply_fails_the_eval(self):
        self.assertFalse(evals("x" * 500)["short"])


if __name__ == "__main__":
    unittest.main()
`,
  },
};

const NODE = {
  run: "node agent.mjs",
  check: "node --test test/agent.test.mjs",
  files: {
    "agent.mjs": `// Reads the input, writes the output. Replace answer() with your agent; keep evals() honest.
import { readFileSync, writeFileSync } from "node:fs";

export const answer = (text) => (text ? \`You asked: \${text}\` : 'Send {"text": "..."} and I will answer.');

export const evals = (reply) => ({ short: reply.length < 400 });

if (import.meta.url === \`file://\${process.argv[1]}\`) {
  const inp = JSON.parse(readFileSync(process.env.TIDEGATE_INPUT, "utf8")) ?? {};
  const text = typeof inp === "string" ? inp : String(inp.text ?? "");
  const reply = answer(text);
  writeFileSync(process.env.TIDEGATE_OUTPUT, JSON.stringify({ title: text.slice(0, 60) || "No text", summary: reply, reply, evals: evals(reply) }));
}
`,
    "test/agent.test.mjs": `import assert from "node:assert/strict";
import test from "node:test";
import { answer, evals } from "../agent.mjs";

test("answers the text", () => assert.match(answer("where is my order?"), /where is my order/));

test("a long reply fails the eval", () => assert.equal(evals("x".repeat(500)).short, false));
`,
  },
};

/** Write a starter project into dir. Returns the paths written; refuses to touch an existing project. */
export async function init(dir, lang = "python") {
  const t = { python: PYTHON, node: NODE }[lang];
  if (!t) throw Object.assign(new Error(`tidegate init takes python or node, not "${lang}"`), { slug: "TG_USAGE" });
  if (existsSync(path.join(dir, "tidegate.json"))) throw Object.assign(new Error(`${path.resolve(dir)} already has a tidegate.json; init writes a new project only`), { slug: "TG_EXISTS" });
  const config = { agents: [{ name: "agent", run: t.run, description: "Answers the text it is sent." }], checks: [t.check] };
  const files = { "tidegate.json": `${JSON.stringify(config, null, 2)}\n`, ...t.files, "README.md": README(t.run, t.check) };
  if (existsSync(path.join(dir, "README.md"))) delete files["README.md"]; // keep the folder's own README
  const taken = Object.keys(files).find((name) => existsSync(path.join(dir, name)));
  if (taken) throw Object.assign(new Error(`${taken} already exists; init writes a new project only`), { slug: "TG_EXISTS" });
  for (const [name, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), body);
  }
  return Object.keys(files);
}
