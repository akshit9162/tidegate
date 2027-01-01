# Changelog

All notable changes to Tidegate. Versions follow [semver](https://semver.org); while it is 0.x, a minor
version may change the tidegate.json format, and the entry says how to update.

## Unreleased

Added:
- `examples/release-notes`: a Node agent (`node notes.mjs`, no dependencies) with a gate and an eval that
  fails when the model invents an issue number.
- `tidegate init [python|node]` writes a starter project that deploys as written: one agent, an eval it
  reports, a test that `checks` runs, and a README. It refuses to write over existing files.
- `--json` on `status`, `runs`, `reviews` and `invoke` prints the API's object as one JSON value, for
  scripts and coding agents. With `--json`, an error goes to stderr as
  `{"error": {"code": "TG_...", "message": "..."}}`, with the same code and exit status as the text form.
- `examples/support-reply`: after sending, `send` asks to run again in a day (`follow_up`) and reports whether
  the customer wrote back as the send run's `outcome`, with tests.

Added (evals for agents with no measurable outcome; guide in [docs/evals.md](docs/evals.md)):
- `"expect"` per agent: rules Tidegate checks on every output (`max_length`, `min_length`, `one_of`,
  `matches`, `not_matches`, `required`), as `expect.<name>` evals that flag runs and count in the gate.
- `"gate": {"compare": "..."}`: a judge picks the better of the candidate's and the live version's outputs
  on each replayed input, asked in both orders; the candidate is blocked if it loses more than it wins.
- `"gate": {"probe": {...}}`: each recent input is rerun as is, with unrelated text, in capitals, or with a
  hidden instruction, and the named output fields must not change.
- `tidegate pin RUN` / `unpin RUN`: every gate replays a pinned input as its own group.
- `tidegate outcome RUN good|bad`: what happened later; the scorecard shows how often the judge and the
  reviews predicted it.
- Edit size in `tidegate scorecard`: how much people changed outputs before accepting them.
- `tidegate suggest-evals [AGENT]`: review notes grouped into judge questions to paste into tidegate.json.

- A review screen per agent at `/review/<project>/<agent>` (`tidegate dashboard AGENT`), drawn from
  `"view"` in tidegate.json: a title and panels (text, email, list, table, diff, link, file, fields), or a
  custom HTML file in a sandboxed frame. Guide in [docs/views.md](docs/views.md).

Added (gating from day one; guide in [docs/evals.md](docs/evals.md#scenarios-tidegate-scenarios-agent)):
- `tidegate scenarios AGENT`: a model writes about 40 test inputs to `scenarios/<agent>.json` from the agent's
  description, tools and code, and code adds tool failures and injections. Every gate replays them on both
  versions as their own group, and they count toward `min_inputs`, so a new agent can be gated before it has
  real traffic. Each scenario's own rules are an eval, `scenario.<name>`.
- `"tools"` per agent: mock tools. On replays the agent calls `$TIDEGATE_TOOLS/<tool>`; Tidegate answers with
  the scenario's mock or the tool's `returns`, records the call, and a scenario's `"calls"` checks how many
  times each tool was called and with what. Live runs are unchanged.

Fixed:
- The README quick start now supplies three inputs so the gate can check the worse reply. With two,
  it stopped at the minimum input count. A Linux CI job covers the block and recovery.
- The gate no longer blocks a version over an eval that only some paths report. An eval the live
  version reports and the candidate does not is still worse when its name is gone from the candidate's
  files; when the files still name it, no replay reached it, and the verdict lists it as "not compared".

To update: restart `tidegate dev`, which adds the three new tables. A Cloudflare deploy needs
`npm run db:remote` once.

## 0.1.3 (2026-12-04)

Changed (the gate now fails closed):
- An eval that the live version reports and the candidate no longer reports counts as worse. Before, a
  candidate could pass by not reporting a check.
- A gated agent with fewer real inputs than `"gate": {"min_inputs": N}` (3 by default, or `replay` when
  smaller) gets the verdict `insufficient_data`: the candidate stays ready, the live version stays, and
  `tidegate deploy` and `git push` fail. Before, the gate compared whatever inputs there were, and with
  none at all it promoted. To update: invoke the agent on a few real inputs before the next gated deploy,
  lower `min_inputs`, or `tidegate promote` the version by hand.

## 0.1.2 (2026-12-02)

Added:
- `"gate": {"replay_failed": N}` also replays the last N older inputs that went wrong (the run failed or
  timed out, a person rejected, revised or corrected it, or an eval failed). They are judged apart from
  the recent inputs, by the same no-worse rule, and the deploy reports
  `went right on 3 of 5 inputs that went wrong before (live 0)`. "Went right" means the replay did not fail
  and no eval failed, so a rejection is only rechecked when the agent has an eval or a judge for it.
- Every CLI error starts with a stable code, as in `tidegate: TG_BAD_JSON: the input is not valid JSON`,
  so scripts and agents can match on the code instead of the wording. Usage errors (`TG_USAGE`) and bad
  JSON input (`TG_BAD_JSON`) exit 2. The codes are listed in `docs/errors.md`. (#6)

Fixed:
- `tidegate dev` now stops its local Worker when it gets SIGTERM (as from launchd or a process manager).
  Before, the Worker kept the port and the next start talked to the old process. The Worker's output goes
  to `~/.tidegate/dev-worker-<port>.log`, and a failed start prints its last lines.

## 0.1.1 (2026-11-27)

Added:
- GitHub webhooks start runs: `"on": {"github": {"events": [...], "secret": "NAME"}}` per agent, at
  `/hooks/<project>/github`. Each delivery's `X-Hub-Signature-256` is checked against the named secret, and
  redeliveries are ignored. Runs started this way are real inputs, so the gate replays them.
  `tidegate status` prints the webhook address.
- An agent can ask for one later run with `{"follow_up": {"in": "20m", "input": {...}}}` in its output
  (1 minute to 1 day; at most 5 in a row).
- `examples/review-reply`: drafts a reply to each review comment GitHub sends, waits for your approval,
  then posts it. Includes signed sample deliveries, so it runs without GitHub.
- `docs/comparisons.md`: how Tidegate compares with Amp, GitHub's agents, Trigger.dev, LangSmith and
  Braintrust, with sources.

Fixed:
- A project without `checks` never went live; its versions stayed "ready" with no live version, while
  `tidegate deploy` printed "Live". `deploy` now says "Ready, but not live" whenever the server did not
  promote the version.
- `tidegate dev --port N` started its runner against port 8787 unless `TIDEGATE_API` was also set, and
  printed a deploy hint that did the same.

Changed:
- The npm page shows the current README and a new package description. Install with
  `npm install -g tidegate`; `npx tidegate` inside a clone of this repo fails because npx finds the repo's
  own package.

## 0.1.0 (2026-11-25)

First public release.

- Deploy gate: each deploy replays recent real inputs on the new and the live version and goes live only
  if it does no worse.
- `tidegate dev`: the Worker, a local database and a runner on one machine, no account.
- Review of flagged runs, corrections as examples, gateway traces with no SDK, judge (Jev, Gemini
  Decision, any OpenAI-compatible server), `git push tidegate main`, Docker isolation, MCP server.
- tidegate.json rejects unknown keys and suggests the one you meant.
- Unknown commands and options exit with status 2.
