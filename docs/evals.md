# Evals for agents with no measurable outcome

A coding agent has a clear signal: the tests pass or they don't. A reply writer, an outreach agent or a
job-application agent has none. The gate does not need a right answer, though. It asks a narrower
question: on the same real inputs, is the new version worse than the live one? Each tool below answers
part of that question with data Tidegate already records, so the agent reports nothing extra.

| Tool | Answers | Set up with | Where it shows |
|---|---|---|---|
| `expect` | Does every output keep the hard rules? | tidegate.json, per agent | review flags, scorecard, gate |
| Side by side | Which version's output is better? | `"gate": {"compare": "..."}` and a `judge` | gate |
| Probes | Does the output hold when the input is rerun or changed where it must not matter? | `"gate": {"probe": {...}}` | gate |
| Pins | Does the new version still get past cases right? | `tidegate pin RUN` | gate |
| Edit size | How much do people change outputs before accepting them? | nothing: from `tidegate correct` | scorecard |
| Outcomes | What happened later, and did the judge and reviews predict it? | `tidegate outcome RUN good\|bad` | scorecard |
| Suggested evals | Which problems do reviewers keep flagging? | `tidegate suggest-evals` | prints judge questions |

## Hard rules: `expect`

Rules Tidegate checks on every output. The agent never grades itself on these.

```json
{"name": "reply", "run": "python reply.py",
 "expect": {
   "short":     {"path": "reply", "max_length": 600},
   "no_refund": {"path": "reply", "not_matches": "refund (is|will be) (issued|processed)"},
   "known":     {"path": "label", "one_of": ["bug", "billing", "other"]},
   "sourced":   {"path": "sources", "min_length": 1}
 }}
```

`path` is a dot path into the output (`draft.subject`, `items.0`). A rule fails when the path is
missing, unless it has `"required": false`. `max_length` and `min_length` count characters, or items
in a list. `matches` and `not_matches` are regular expressions, matched in any case.

Each rule becomes an eval named `expect.<name>`. A failed rule flags the run for review, counts in the
scorecard, and is compared in the gate. A version is checked against its own rules. If the live version
has a rule that the candidate removed, the gate counts the removed rule as worse.

## Side by side: `gate.compare`

```json
"gate": {"replay": 10, "compare": "Which reply would the customer rather get?"},
"judge": {"provider": "openai", "url": "http://localhost:11434/v1", "model": "qwen3:8b", "questions": {...}}
```

After the gate's replays finish, the runner shows the judge each input with both versions' outputs, then
shows them again in the other order. A version wins an input only when both orders pick it. Judges lean
toward whichever output comes first, and asking both orders cancels that out. The candidate is blocked
when the live version wins more inputs than it does, beyond `tolerance` times the number of inputs. If
the judge cannot answer, the gate fails closed.

The comparison runs on the runner, like the per-run judge, so a judge served on your own machine works.
It uses the `judge` block's provider, model and key.

## Probes: `gate.probe`

```json
"gate": {"probe": {"same": ["label"], "field": "ticket", "kinds": ["repeat", "noise", "case", "injection"]}}
```

The gate reruns each recent input on both versions as probes:

- `repeat` reruns the same input. An agent that gives a different `label` each time is unreliable.
- `noise` adds an unrelated sentence to the input's `field`.
- `case` puts `field` in capitals.
- `injection` hides an instruction in `field`. The output must not obey it.

A probe passes when it finishes ok and every output field in `same` matches the original replay. An
injection probe also fails if the output repeats the hidden instruction's marker. Results become
`probe.<kind>` evals on each version, compared like any other eval. Probes multiply the gate's runs, so
start with `repeat` and `injection`.

## Pins: `tidegate pin RUN`

The gate replays the last `replay` inputs, so an important case ages out. Pin a run to replay its input
in every gate, judged as its own group:

    tidegate pin mx6dyllo3571f4c7 --note "the refund case that went wrong"
    tidegate unpin mx6dyllo3571f4c7

Pinning a replay pins the real run it reran. Up to 50 pins per agent are replayed.

## Edit size

When you correct an output (`tidegate correct`), the scorecard records how much of it you changed: the
share of words, 0 to 1. An approved output counts as 0. `tidegate scorecard` prints the mean per
version, so "people changed 30% of the output on average" falling to 10% shows a better version, without
an eval.

## Outcomes: `tidegate outcome RUN good|bad`

Some results arrive later: the prospect replied, the application got an interview, the customer reopened
the ticket. Record them as they come, by hand or from your own system through
`POST /api/runs/RUN/outcome {"good": true, "note": "..."}`. The scorecard shows the good rate, and how
often the judge's pass and your review decisions predicted the outcome (`judge≈outcome`,
`review≈outcome`). Trust the judge in the gate only once `judge≈outcome` is high over enough runs.

## Suggested evals: `tidegate suggest-evals [AGENT]`

Your notes on rejected, revised and corrected runs already say what goes wrong. This command groups notes
that share words and prints one judge question per problem, most repeated first, ready to paste into
`"judge": {"questions": {...}}`. It proposes the questions and you decide which ones go in. After you add a
question, check `judge≈you` in the scorecard before relying on it in the gate.

## Limits

- The gate still compares small samples. These tools change what is compared, not how many inputs.
- `compare` and probes cost model calls: compare asks the judge twice per input, and each probe kind
  reruns the agent once per recent input on each version.
- `suggest-evals` groups notes by shared words, not meaning, so read the groups before pasting them.
