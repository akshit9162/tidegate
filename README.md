<h1><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/header-dark.svg">
  <img alt="Tidegate. A worse agent can't go live." src="docs/header-light.svg" width="100%">
</picture></h1>

[![npm](https://img.shields.io/npm/v/tidegate)](https://www.npmjs.com/package/tidegate) [![test](https://github.com/akshit9162/tidegate/actions/workflows/test.yml/badge.svg)](https://github.com/akshit9162/tidegate/actions/workflows/test.yml) [![license](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**A worse agent can't go live.** Tidegate is an open-source deploy gate for AI agents. Every deploy
replays the last real inputs on the new version and the live one, and promotes the new version only if it
does no worse.

```text
$ tidegate deploy
Blocked: worse than the live version on 3 real inputs. The live version stays.
  reply: short 100% (live 100%), no_promises 0% (live 100%)
    worse: eval no_promises passes 0% vs 100% live
  Ship it anyway: tidegate promote <version>
```

<p align="center"><img src="docs/demo.gif" alt="A change that makes a support agent promise fixes is blocked by the gate on 5 real inputs; the fix goes live." width="760"></p>

| | |
|---|---|
| Install | `npm install -g tidegate` ([npm](https://www.npmjs.com/package/tidegate)) |
| Status | 0.1. Runs on your machine (`tidegate dev`) or your own Cloudflare account. No hosted version yet. |
| Compared with LangSmith, Braintrust, Trigger.dev and others | [docs/comparisons.md](docs/comparisons.md) |

## The problem

- **Agents change all the time.** A prompt edit, a model swap, or a rule the agent rewrote itself.
- **Tests use made-up inputs.** Real users send things nobody wrote a test for.
- **Comparing versions is a manual step.** Someone has to remember to run it before shipping.
- **Hosting is glue.** A host, a tracing SDK inside the agent, and an eval script, wired together by hand.

## What Tidegate does

<table>
<tr>
<td width="33%" valign="top">

### For you
- `tidegate deploy` or `git push`
- **Versions** kept; rollback is one command
- A **review queue** with only the risky runs
- A **scorecard** per version

</td>
<td width="33%" valign="top">

### For your agent
- **Any language**: read a JSON file, write one
- **Endpoints, schedules, GitHub webhooks**
- **Secrets** and saved files between runs
- Model calls **recorded with no SDK**
- **Examples** from runs you approved

</td>
<td width="33%" valign="top">

### The gate
- Replays the last **real inputs** on both versions
- Compares **evals, judge answers and errors**
- Goes live **only if no worse**
- Optionally reruns **old failures** as their own group
- **Fails closed**: a dropped eval counts as worse; too few inputs means no decision
- Works for agents with **no pass/fail signal**: rules, a [side-by-side judge, probes and outcomes](docs/evals.md)
- A [review screen per agent](docs/views.md), drawn for its use case

</td>
</tr>
</table>

## How it fits together

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.svg">
  <img alt="Deploys and events reach one Cloudflare Worker holding the deploy gate, runs and review, a model gateway, D1 and R2. Runners anywhere claim runs and execute agents in Docker; their model calls pass through the gateway to your provider. A judge scores each run, and a person sees only flagged runs." src="docs/architecture-light.svg" width="100%">
</picture>

## Used for real

pr-steward answers review comments and CI failures on my open-source pull requests. It has run on
Tidegate unattended since 26 November 2026. Counts as of 10 December 2026:

| | |
|---|---|
| Runs | 716 checks for new events, 50 fix attempts, 12 deployed versions |
| Acted | 6 review replies, 1 merge of `main` to resolve a conflict |
| Held back | 11 times it stopped and asked me: fixes that failed its own checks, conflicts it would not resolve |

Where this is thin:
- **Small samples.** The gate replays a handful of inputs, so it catches large regressions, not small ones.
- **One real user so far.** The numbers above are one agent, run by me.
- **Replays run the agent for real.** An agent with side effects must check `TIDEGATE_TRIGGER=replay`.
- **A false alarm, fixed.** Until 10 December the gate blocked two good pr-steward versions because
  checks that only some paths report were counted as dropped.

More in [where Tidegate is behind](docs/comparisons.md#where-tidegate-is-behind).

### Tested on

| | |
|---|---|
| Local | macOS 26.5, Node 24, Docker 29 (`tidegate dev`, `tidegate runner --isolate docker`) |
| CI | Ubuntu, Node 22 |
| Cloud | Cloudflare Workers, D1 and R2 via Wrangler 4.166 |

## Try it in two minutes

You need Node 20+ and Python 3. No account, no API key.

```sh
npm install -g tidegate
git clone https://github.com/akshit9162/tidegate && cd tidegate/examples/support-reply
tidegate dev                   # leave it running
```

In a second terminal, in the same folder, give the gate its default minimum of three inputs:

```sh
tidegate deploy                # live at http://localhost:8787/p/support-reply
tidegate invoke reply '{"email": "Where is my order?"}'
tidegate invoke reply '{"email": "My parcel is late"}'
tidegate invoke reply '{"email": "Can I change the delivery address?"}'

sed -i.bak 's/get back to you shortly/guarantee a fix by tomorrow/' reply.py
tidegate deploy                # Blocked: worse than the live version on 3 real inputs
mv reply.py.bak reply.py
tidegate deploy                # Gate passed: the original goes live again
```

Without an API key the example answers from a template. To use a model: `tidegate secret set ANTHROPIC_API_KEY`.

## Commands

| Command | What it does |
|---|---|
| `tidegate init [python\|node]` | Write a starter agent that deploys as written |
| `tidegate deploy [--no-promote] [--replay AGENT]` | Upload; live when checks and the gate pass |
| `tidegate invoke AGENT [JSON]` | Run an agent and print its output |
| `tidegate reviews` / `approve` / `correct` / `revise` / `reject RUN` | Work the review queue |
| `tidegate runs` / `trace RUN` / `scorecard` / `logs RUN` | See what ran, its model calls, and how each version does |
| `tidegate promote VERSION` / `rollback [VERSION]` | Override the gate, or go back |
| `tidegate secret set NAME` | Store a secret |
| `tidegate runner [--isolate docker]` | Run agents, each in its own container |
| `tidegate mcp` | Deploy, invoke, status and runs as MCP tools |

`status`, `runs`, `reviews` and `invoke` take `--json` for scripts and coding agents.

## Docs

| | |
|---|---|
| [Writing an agent](docs/writing-agents.md) | The contract, evals, review, webhooks, follow-ups, examples |
| [Running it yourself](docs/self-hosting.md) | From source, on Cloudflare, git deploys, tests |
| [How it compares](docs/comparisons.md) | LangSmith, Braintrust, Moda, Trigger.dev, Amp, GitHub's agents |
| [SPEC.md](SPEC.md) | The full design: the gate, the judge, the loop |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Setup, layout, what a pull request needs. Start with a [good first issue](https://github.com/akshit9162/tidegate/labels/good%20first%20issue); questions go to [Discussions](https://github.com/akshit9162/tidegate/discussions) |

## License

Apache 2.0
