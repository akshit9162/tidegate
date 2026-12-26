# Writing an agent

- Read the input from the JSON file at `$TIDEGATE_INPUT` and write the output as JSON to `$TIDEGATE_OUTPUT`.
  Print logs to stdout. That is the whole contract, so any language and any framework works.
- Call your model as usual. `ANTHROPIC_BASE_URL` and `OPENAI_BASE_URL` point at Tidegate, which records
  each call and passes it on with your own key.
- Report how sure you are and how you did: `{"confidence": 0.8, "evals": {"cites_source": true}}`.
  With no way to check your own output, let Tidegate check it: rules, a side-by-side judge, probes and
  outcomes are in [evals for agents with no measurable outcome](evals.md).
- Give the agent its own review screen with `"view"`: an email, a diff, a table, or your own HTML file.
  See [a review screen for each agent](views.md).
- `$TIDEGATE_EXAMPLES` holds reviewed outputs: `good` (approved or corrected) and `avoid` (rejected, with
  the reviewer's note). Use them as few-shot examples.
- Files in tidegate.json `state` are kept between runs; files written to `$TIDEGATE_FILES` are kept with the
  run and shown in review; listed secrets arrive as environment variables.
- `"review": {"then": "send", "when": "flagged"}` holds risky runs for a person and runs `send` with the
  approved output. Replays never trigger `send`; an agent that acts itself should check
  `TIDEGATE_TRIGGER=replay`.
- `"on": {"github": {"events": ["pull_request_review.submitted", "check_run"], "secret": "GITHUB_WEBHOOK_SECRET"}}`
  starts a run for each GitHub webhook delivery of those events, with `{event, action, delivery, payload}`
  as input. Point the repo's webhook at the `github_webhook_url` that `tidegate status` prints, with content
  type `application/json` and the same secret (`tidegate secret set GITHUB_WEBHOOK_SECRET`). Deliveries
  with a wrong signature are refused, and a redelivery starts nothing new.
- Declare the tools the agent calls under `"tools"`. On a replay, `$TIDEGATE_TOOLS` is set and the agent
  calls `POST $TIDEGATE_TOOLS/<tool>` instead of the real tool; Tidegate answers with a mock and records the
  call. Live runs call the real tool. See [mock tools](evals.md#mock-tools-tools).
- `scenarios/<agent>.json` holds test inputs every gate replays; `tidegate scenarios AGENT` writes about 40.
  See [scenarios](evals.md#scenarios-tidegate-scenarios-agent).
- `{"follow_up": {"in": "20m", "input": {...}}}` in the output runs the agent again later, for example to
  check CI on a commit it pushed. From 1 minute to 1 day ahead, at most 5 in a row; replays never follow up.
- `{"outcome": {"good": true, "note": "CI green on abc123"}}` in a follow-up's output records what happened
  to the run that started the chain, the same as `tidegate outcome RUN good`. Use it to check your own work
  later (did CI pass, did the bug stay fixed) so outcomes, and the scorecard's judge≈outcome, fill in without
  anyone typing them. Only follow-up runs can report one.
- `"model": "claude-opus-5-5"` on an agent in tidegate.json says which model it runs. With a judge, Tidegate
  then refuses a judge from the same vendor (a model does not grade its own vendor's work) unless the judge
  has `"same_vendor": true`.

## Examples
| Example | What it shows |
|---|---|
| [`examples/support-reply`](../examples/support-reply) | Everything above |
| [`examples/review-reply`](../examples/review-reply) | Drafts replies to review comments from a GitHub webhook and posts the ones you approve |
| [`examples/ticket-triage`](../examples/ticket-triage) | State and schedules |
| [`examples/release-notes`](../examples/release-notes) | A Node agent with no framework: calls a model through `ANTHROPIC_BASE_URL`, falls back to a template without a key, reports an eval, and is gated |

The full design, including the judge and the gate, is in [SPEC.md](../SPEC.md).
