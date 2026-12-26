import assert from "node:assert/strict";
import test from "node:test";
import { evals, notesFromTemplate, run } from "../notes.mjs";

const commits = ["Fix login loop (#12)", "Add CSV export", "Bump lodash"];

test("without a key it writes one line per commit, from a template", () => {
  assert.equal(notesFromTemplate(commits), "- Fix login loop (#12)\n- Add CSV export\n- Bump lodash");
});

test("an issue number the commits never mention fails the eval", () => {
  assert.equal(evals("- Fixed login (#12)", commits).no_new_issue_numbers, true);
  assert.equal(evals("- Fixed login (#13)", commits).no_new_issue_numbers, false);
});

test("run uses the model when a key is set and reports the eval on its answer", async () => {
  const asked = [];
  const model = async (prompt) => {
    asked.push(prompt);
    return "- Login no longer loops (#99)";
  };
  const out = await run({ commits }, { ANTHROPIC_API_KEY: "k" }, model);
  assert.match(asked[0], /Add CSV export/);
  assert.equal(out.notes, "- Login no longer loops (#99)");
  assert.equal(out.evals.no_new_issue_numbers, false);
  assert.equal(out.confidence, 0.3);
});

test("run falls back to the template with no key, and never calls the model", async () => {
  const out = await run({ commits }, {}, async () => assert.fail("no key, no model call"));
  assert.equal(out.notes, notesFromTemplate(commits));
  assert.equal(out.evals.no_new_issue_numbers, true);
});

test("an input with no commits is answered, not crashed on", async () => {
  const out = await run(null, {}, null);
  assert.match(out.notes, /No commits/);
});
