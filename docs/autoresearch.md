# Autoresearch

Autoresearch is a built-in plugin (`plugins/autoresearch/`). You give it a git repo, a goal, and an evaluator command that writes a JSON result. Agents propose changes, the plugin scores each one, and a change is kept when it beats the current best by more than the evaluator's noise and satisfies all metric constraints.

For how built-ins load, see [plugins.md](plugins.md#built-in-plugins).

## Shape of a run

A run is a tree of candidates grown in generations.

1. The baseline commit is evaluated first. It is the root node (`baseline`).
2. Each generation, a researcher agent reads the archive, generation history, pinned user guidance, and notes, inspects candidates (curves, samples, diffs, logs) with `autoresearch_inspect_candidate`, and calls `autoresearch_submit_plan` with up to `candidatesPerGeneration` hypotheses. Each names a parent: `baseline`, `best` (or `incumbent`), or any evaluated candidate.
3. One executor agent per hypothesis works in its own worktree cut from the parent commit (`c<generation>-<n>`). Up to `parallelism` executors implement concurrently; up to `evalParallelism` (default `1`) evaluations run concurrently across 0-based `PIMI_SLOT` slots. After each attempt the plugin runs `checks`, commits with `--no-verify`, verifies protected paths, and evaluates. Crashes, check failures, and invalid evaluations retry up to `attemptsPerCandidate`; clean valid evaluations that score worse than the parent stop unless `retryScored` is true. An executor may also pass `abandon: true` to `autoresearch_report` to stop early. The best valid attempt's commit is kept.
4. When the generation finishes, the best candidate is compared with the current best. At most one candidate is promoted per generation. A single all-failed generation logs a note and continues; two consecutive all-failed generations fail the run.

Generation state is `planning`, `executing`, `evaluated`, `committed`, saved after every transition. Run status is `running`, `paused`, `stopped`, `completed`, or `failed`.

Agents in any chat can drive runs:

- `autoresearch_start` starts a run (`directory`, `researcher`, and `executor` default to the calling agent's cwd and provider).
- `autoresearch_status` lists runs or describes one with candidates and live evaluations.
- `autoresearch_inspect_candidate` reads any candidate's metrics, params, curve trajectories, samples, checkpoints, git diff, and evaluator output.
- `autoresearch_steer` adds pinned user guidance for future generations, manually promotes an evaluated candidate, or live-updates settings (`generations`, `candidatesPerGeneration`, `parallelism`, `evalParallelism`, `attemptsPerCandidate`, `retryScored`, `minGain`, `noiseFactor`, `timeoutSec`, `budget`).
- `autoresearch_control` pauses, resumes (including completed runs whose `generations` was raised), stops, or finalizes any evaluated candidate.

Plugin restart turns every `running` run into `paused`, because its agents are gone. Resume continues the current generation: candidates without a score are redone from their parent, and planning restarts if no plan was stored. One controller owns a run at a time.

## Evaluator contract

The command runs through the shell with the candidate worktree as `cwd`, with these variables:

| Variable                | Meaning                                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `PIMI_REPO`             | Absolute path of the source repository root                                                                             |
| `PIMI_CANDIDATE`        | Absolute path of the candidate worktree                                                                                 |
| `PIMI_EVALUATOR`        | Absolute path of the frozen evaluator folder                                                                            |
| `PIMI_OUTPUT`           | Path the evaluator must write its result to                                                                             |
| `PIMI_PROGRESS`         | Path of a file the evaluator may append progress lines to while it runs                                                 |
| `PIMI_ARTIFACTS`        | A folder kept until the run is deleted. Write files you want to keep here; the worktree is removed after each candidate |
| `PIMI_PARENT_ARTIFACTS` | Artifacts folder of the parent candidate's kept attempt (empty for baseline), for warm-starting from parent checkpoints |
| `PIMI_RUN_ID`           | Run id                                                                                                                  |
| `PIMI_CANDIDATE_ID`     | Candidate id (`baseline`, `c1-1`, ...)                                                                                  |
| `PIMI_PARENT_ID`        | Parent candidate id (empty for baseline)                                                                                |
| `PIMI_GENERATION`       | Generation number (`0` for baseline)                                                                                    |
| `PIMI_ATTEMPT`          | Attempt number, starting at 1                                                                                           |
| `PIMI_REPEAT`           | Repeat number, starting at 1                                                                                            |
| `PIMI_SLOT`             | 0-based evaluation slot (`0 .. evalParallelism - 1`), for GPU pinning such as `CUDA_VISIBLE_DEVICES=$PIMI_SLOT`         |

The output file is JSON: `{ "objective"?: number | null, "metrics"?: {...}, "params"?: {...}, "samples"?: [...], "checkpoints"?: [...], "summary"?: string, "valid"?: boolean, "failure"?: string }`. Exit code 0 with a finite `objective`, `valid` not false, and every metric constraint satisfied is a valid evaluation. When `valid` is `false` (for example after divergence or NaN loss), `objective` may be omitted or null and any reported `metrics`, `params`, `samples`, `checkpoints`, and `summary` are still recorded for inspection. Crashed or timed-out evaluations also keep the latest metrics, params, samples, and checkpoints written to `$PIMI_PROGRESS`. Stdout and stderr tails (8 KB each) are stored per evaluation; live output watches both stdout and stderr (splitting `\r` for `tqdm` and stripping ANSI codes). A timeout kills the whole process tree.

Only `objective` decides promotion among valid candidates; `constraints` (`{ metric, op, value }`) enforce hard guardrails on reported metrics (such as `vram_gb <= 80` or `mmlu >= 0.7`) and invalidate candidates that violate them.

Write `metrics` for every number you would want to compare between candidates. Write `params` for every setting a candidate may change, so the table can show what differed. Write `samples` when the output is something a person judges by reading it. Use the same sample `name` in every candidate: samples are lined up across candidates by `name`.

While the command runs, append one JSON object per line to `$PIMI_PROGRESS`. Each line may hold `step`, `totalSteps`, `metrics`, `params`, `samples`, `checkpoints`, `resources`, and `message`. `null` values inside `metrics` are ignored rather than skipping the line. `resources` is a map of names to numbers or short text for the machine doing the work, such as `{"gpu_util": 87, "vram_gb": 13.2, "gpu": "T4"}`. The run screen shows them live, numbers with sparklines, and drops them when the evaluation ends. When training runs elsewhere, such as a hosted notebook, have the evaluator poll that machine and write what it reads. Write a line every few seconds, not every iteration: the plugin reads the file once a second and keeps 400 points per metric. Include `totalSteps` once and the UI shows progress and time left. Bad progress lines are skipped and counted; they never fail the evaluation.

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

A training run (Python). Uses `PIMI_SLOT` to pin the GPU, optionally warm-starts from `PIMI_PARENT_ARTIFACTS`, streams loss/rate/throughput every 50 steps, logs `val_loss`, samples, and checkpoints at eval intervals, and returns `valid: false` cleanly if loss diverges.

```python
import json, math, os

os.environ.setdefault("CUDA_VISIBLE_DEVICES", os.environ.get("PIMI_SLOT", "0"))

def progress(**line):
    with open(os.environ["PIMI_PROGRESS"], "a") as f:
        f.write(json.dumps(line) + "\n")

config = load_config()
for step in range(1, config.steps + 1):
    loss, lr, tps = train_step()
    if not math.isfinite(loss):
        json.dump(
            {"valid": False, "failure": f"Non-finite train_loss at step {step}"},
            open(os.environ["PIMI_OUTPUT"], "w"),
        )
        raise SystemExit(0)
    if step % 50 == 0:
        progress(step=step, totalSteps=config.steps, metrics={"train_loss": loss, "lr": lr, "tokens_per_s": tps})
    if step % config.eval_every == 0:
        val = validate()
        path = save_checkpoint(os.path.join(os.environ["PIMI_ARTIFACTS"], f"step-{step}.pt"))
        progress(
            step=step,
            metrics={"val_loss": val},
            samples=[{"name": f"prompt-{k}", "prompt": p, "text": generate(p)} for k, p in enumerate(PROMPTS)],
            checkpoints=[{"step": step, "name": f"step-{step}", "path": path, "metrics": {"val_loss": val}}],
        )
val = validate()
json.dump(
    {"objective": val, "metrics": {"val_loss": val}, "params": {"lr": config.lr, "rank": config.rank}},
    open(os.environ["PIMI_OUTPUT"], "w"),
)
```

Each candidate is evaluated `repeats` times (default `1`; use `3+` for noisy benchmarks). The mean is its score, and the sample standard deviation is its noise.

`evaluator.files` are copied out of the baseline commit, read from git objects and not from your working tree, into a folder the plugin owns. The folder's sha256 is checked before every evaluation. A mismatch fails the run.

## Isolation

What the plugin enforces:

- Evaluator files live outside every worktree, are fingerprinted, and are re-hashed before each evaluation.
- Candidate changes are committed with `--no-verify` after each attempt. The diff against the parent must not touch `protectedPaths` or `evaluator.files`; if it does, the attempt is invalid.
- `inputs` (untracked fixtures a candidate needs isolated) are copied from the source checkout into each worktree and refreshed before every evaluation. Candidate commits exclude them by pathspec.
- `sharedPaths` (large untracked datasets, model weights, caches, or virtual environments) are symlinked from the source checkout into each worktree without copying bytes, and excluded from candidate commits by pathspec.
- `evaluator.files`, `protectedPaths`, `inputs`, and `sharedPaths` are repository-relative; absolute paths and `..` are rejected.
- `HEAD` and tracked status of the worktree are checked around each evaluation, so an evaluator that rewrites tracked files invalidates the attempt.
- Your checkout is never touched. Branches are `autoresearch/<runId>/<candidateId>` and are kept after the workspace is archived.

Known limits:

- Executors use their provider's own tools. The plugin checks results afterward; it cannot stop an agent reading or writing outside its worktree, or mutating a symlinked `sharedPaths` target in place.
- `PIMI_ARTIFACTS` folders are not pruned. A run that saves large files per candidate needs the disk for all of them until it is deleted.
- The baseline is a commit. Uncommitted changes in your checkout are not part of it.
- `maxCostUsd` counts only what the provider reports. A provider that reports no cost counts as zero, so the limit cannot stop it. Turn and minute budgets always apply.
- Agents get the plan, report, and inspect tools through the provider's Pimi tool catalog. A provider whose `pimiTools` policy disables them cannot run as researcher.
- The researcher and executor run in the provider's unattended mode (`isUnattended` from `providers.listModes`) unless you set `modeId`. A permission request ends the attempt as failed; the plugin cannot answer it.

## Noise rule

`gain` is the candidate mean minus the current best's mean, signed so positive is better for the chosen direction. `noise` is `max(current best stdev, candidate stdev)`.

A candidate is promoted only if `gain > minGain` and `gain > noiseFactor * noise`. Equal never promotes. Confidence is `gain / noise`, empty when noise is 0. With `repeats: 1` the standard deviation is 0, so only `minGain` guards promotion.

## Budgets

Every agent turn counts. When `maxAgentTurns`, `maxCostUsd`, or `maxMinutes` is reached, running evaluations finish, no new generation or candidate starts, and the run completes with reason "budget".

## Finalize

`autoresearch.finalize.request` creates a branch (default `autoresearch/<name>-final`, or `autoresearch/<name>-<candidateId>` when targeting a specific candidate) holding one commit: the chosen candidate's tree on top of the baseline commit, with the lineage of changes in the commit message. It fails if the branch exists or the target has no evaluated commit. It uses `git commit-tree`, so nothing is checked out.

## Storage

`<plugin data dir>/runs/<runId>/` holds `run.json` (written through a temp file and rename), `notes.jsonl`, `evaluator/`, `evals/<candidateId>/`, and `artifacts/<candidateId>/`. Each evaluation leaves `<attempt>-<repeat>.json` (the record), `.progress.jsonl` (the raw progress lines) and `.series.json` (the decimated curves) under `evals/`, and its `PIMI_ARTIFACTS` folder `<attempt>-<repeat>/` under `artifacts/`. Deleting a run removes that folder and its `autoresearch/<runId>/*` branches. Delete is allowed only for stopped, completed, and failed runs.
