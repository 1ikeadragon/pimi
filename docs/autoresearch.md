# Autoresearch

Autoresearch is a built-in plugin (`plugins/autoresearch/`). You give it a git repo, a goal, and an evaluator command that prints a number. Agents propose changes, the plugin scores each one, and a change is kept only when it beats the current best by more than the evaluator's own noise.

For how built-ins load, see [plugins.md](plugins.md#built-in-plugins).

## Shape of a run

A run is a tree of candidates grown in generations.

1. The baseline commit is evaluated first. It is the root node (`baseline`).
2. Each generation, a researcher agent reads the archive and notes and calls `autoresearch_submit_plan` with up to `candidatesPerGeneration` hypotheses. Each names a parent: `baseline`, `best` (the current best), or any evaluated candidate.
3. One executor agent per hypothesis works in its own worktree cut from the parent commit (`c<generation>-<n>`). After every attempt the plugin runs the checks, commits, verifies protected paths, and evaluates. If the gain over the parent is not positive, the executor gets the scores and output tails and tries again, up to `attemptsPerCandidate`. The best attempt's commit is the candidate.
4. When the generation finishes, the best candidate is compared with the current best. At most one candidate is promoted per generation.

Generation state is `planning`, `executing`, `evaluated`, `committed`, saved after every transition. Run status is `running`, `paused`, `stopped`, `completed`, or `failed`.

Agents in any chat can drive runs: `autoresearch_start` starts one, `autoresearch_status` lists runs or describes one with its candidates and running evaluations, and `autoresearch_control` pauses, resumes, stops, or finalizes.

Plugin restart turns every `running` run into `paused`, because its agents are gone. Resume continues the current generation: candidates without a score are redone from their parent, and planning restarts if no plan was stored. One controller owns a run at a time.

## Evaluator contract

The command runs through the shell with the candidate worktree as `cwd`, with these variables:

| Variable         | Meaning                                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `PIMI_CANDIDATE` | Absolute path of the candidate worktree                                                                                 |
| `PIMI_EVALUATOR` | Absolute path of the frozen evaluator folder                                                                            |
| `PIMI_OUTPUT`    | Path the evaluator must write its result to                                                                             |
| `PIMI_PROGRESS`  | Path of a file the evaluator may append progress lines to while it runs                                                 |
| `PIMI_ARTIFACTS` | A folder kept until the run is deleted. Write files you want to keep here; the worktree is removed after each candidate |
| `PIMI_REPEAT`    | Repeat number, starting at 1                                                                                            |

The output file is JSON: `{ "objective": number, "metrics"?: {...}, "params"?: {...}, "samples"?: [...], "checkpoints"?: [...], "summary"?: string, "valid"?: boolean, "failure"?: string }`. Exit code 0 with a finite `objective` and `valid` not false is a valid evaluation. Anything else makes the attempt invalid, with the reason shown in the UI. Stdout and stderr tails (8 KB each) are stored per evaluation. A timeout kills the whole process tree.

Only `objective` decides promotion. Everything else is for you to read in the UI.

Write `metrics` for every number you would want to compare between candidates. Write `params` for every setting a candidate may change, so the table can show what differed. Write `samples` when the output is something a person judges by reading it. Use the same sample `name` in every candidate: samples are lined up across candidates by `name`.

While the command runs, append one JSON object per line to `$PIMI_PROGRESS`. Each line may hold `step`, `totalSteps`, `metrics`, `params`, `samples`, `checkpoints`, `resources`, and `message`. `resources` is a map of names to numbers or short text for the machine doing the work, such as `{"gpu_util": 87, "vram_gb": 13.2, "gpu": "T4"}`. The run screen shows them live, numbers with sparklines, and drops them when the evaluation ends. When training runs elsewhere, such as a hosted notebook, have the evaluator poll that machine and write what it reads. Write a line every few seconds, not every iteration: the plugin reads the file once a second and keeps 400 points per metric. Include `totalSteps` once and the UI shows progress and time left. Bad progress lines are skipped and counted; they never fail the evaluation.

Examples, each a complete evaluator.

A benchmark (shell). It writes no progress file.

```sh
#!/bin/sh
./load-test --duration 30 > "$PIMI_ARTIFACTS/load.txt"
echo '{"objective": 812.4, "metrics": {"p50_ms": 11.2, "p99_ms": 48.0}}' > "$PIMI_OUTPUT"
```

A prompt evaluation (Python). `name` is the case id, `prompt` the input, `text` the model's answer.

```python
import json, os

cases = json.load(open(os.path.join(os.environ["PIMI_CANDIDATE"], "cases.json")))
passed, samples = 0, []
for i, case in enumerate(cases, 1):
    answer = run_model(case["prompt"])
    passed += answer == case["expected"]
    samples.append({"name": case["id"], "prompt": case["prompt"], "text": answer})
    with open(os.environ["PIMI_PROGRESS"], "a") as f:
        f.write(json.dumps({"step": i, "totalSteps": len(cases), "metrics": {"pass_rate": passed / i}}) + "\n")
rate = passed / len(cases)
json.dump({"objective": rate, "metrics": {"pass_rate": rate}, "samples": samples}, open(os.environ["PIMI_OUTPUT"], "w"))
```

A training run (Python). Every 50 steps it appends loss, rate and throughput. At each evaluation interval it appends `val_loss`, three samples with fixed names, and a checkpoint under `$PIMI_ARTIFACTS`. At the end it writes `objective`, final `metrics`, and `params` read from its config.

```python
import json, os

def progress(**line):
    with open(os.environ["PIMI_PROGRESS"], "a") as f:
        f.write(json.dumps(line) + "\n")

config = load_config()
for step in range(1, config.steps + 1):
    loss, lr, tps = train_step()
    if step % 50 == 0:
        progress(step=step, totalSteps=config.steps, metrics={"train_loss": loss, "lr": lr, "tokens_per_s": tps})
    if step % config.eval_every == 0:
        path = save_checkpoint(os.path.join(os.environ["PIMI_ARTIFACTS"], f"step-{step}.pt"))
        progress(
            step=step,
            metrics={"val_loss": validate()},
            samples=[{"name": f"prompt-{k}", "prompt": p, "text": generate(p)} for k, p in enumerate(PROMPTS)],
            checkpoints=[{"step": step, "name": f"step-{step}", "path": path, "metrics": {"val_loss": validate()}}],
        )
json.dump(
    {"objective": validate(), "metrics": {"val_loss": validate()}, "params": {"lr": config.lr, "rank": config.rank}},
    open(os.environ["PIMI_OUTPUT"], "w"),
)
```

Each candidate is evaluated `repeats` times. The mean is its score, and the sample standard deviation is its noise.

`evaluator.files` are copied out of the baseline commit, read from git objects and not from your working tree, into a folder the plugin owns. The folder's sha256 is checked before every evaluation. A mismatch fails the run.

## Isolation

What the plugin enforces:

- Evaluator files live outside every worktree, are fingerprinted, and are re-hashed before each evaluation.
- Candidate changes are committed normally after each attempt. The diff against the parent must not touch `protectedPaths` or `evaluator.files`; if it does, the attempt is invalid.
- `inputs` (untracked data a candidate needs) are copied from the source checkout into each worktree, and copied again before every evaluation so an agent's edits to them never reach a score. Candidate commits exclude them by pathspec.
- `evaluator.files`, `protectedPaths` and `inputs` are repository-relative; absolute paths and `..` are rejected.
- `HEAD` and tracked status of the worktree are checked around each evaluation, so an evaluator that rewrites tracked files invalidates the attempt.
- Your checkout is never touched. Branches are `autoresearch/<runId>/<candidateId>` and are kept after the workspace is archived.

Known limits:

- Executors use their provider's own tools. The plugin checks results afterward; it cannot stop an agent reading or writing outside its worktree.
- `PIMI_ARTIFACTS` folders are not pruned. A run that saves large files per candidate needs the disk for all of them until it is deleted.
- The baseline is a commit. Uncommitted changes in your checkout are not part of it.
- `maxCostUsd` counts only what the provider reports. A provider that reports no cost counts as zero, so the limit cannot stop it. Turn and minute budgets always apply.
- Agents get the plan and report tools through the provider's Pimi tool catalog. A provider whose `pimiTools` policy disables them cannot run as researcher.
- The researcher and executor run in the provider's unattended mode (`isUnattended` from `providers.listModes`) unless you set `modeId`. A permission request ends the attempt as failed; the plugin cannot answer it.

## Noise rule

`gain` is the candidate mean minus the current best's mean, signed so positive is better for the chosen direction. `noise` is the larger of the baseline's and the current best's standard deviation.

A candidate is promoted only if `gain > minGain` and `gain > noiseFactor * noise`. Equal never promotes. Confidence is `gain / noise`, empty when noise is 0. With `repeats: 1` the standard deviation is 0, so only `minGain` guards promotion.

## Budgets

Every agent turn counts. When `maxAgentTurns`, `maxCostUsd`, or `maxMinutes` is reached, running evaluations finish, no new generation or candidate starts, and the run completes with reason "budget".

## Finalize

`autoresearch.finalize.request` creates a branch (default `autoresearch/<name>-final`) holding one commit: the current best's tree on top of the baseline commit. It fails if the branch exists or no candidate beat the baseline. It uses `git commit-tree`, so nothing is checked out.

## Storage

`<plugin data dir>/runs/<runId>/` holds `run.json` (written through a temp file and rename), `notes.jsonl`, `evaluator/`, `evals/<candidateId>/`, and `artifacts/<candidateId>/`. Each evaluation leaves `<attempt>-<repeat>.json` (the record), `.progress.jsonl` (the raw progress lines) and `.series.json` (the decimated curves) under `evals/`, and its `PIMI_ARTIFACTS` folder `<attempt>-<repeat>/` under `artifacts/`. Deleting a run removes that folder and its `autoresearch/<runId>/*` branches. Delete is allowed only for stopped, completed, and failed runs.
