# Autoresearch

Autoresearch is a built-in plugin (`plugins/autoresearch/`). You give it a git repo, a goal, and an evaluator command that prints a number. Agents propose changes, the plugin scores each one, and a change is kept only when it beats the current best by more than the evaluator's own noise.

For how built-ins load, see [plugins.md](plugins.md#built-in-plugins).

## Shape of a run

A run is a tree of candidates grown in generations.

1. The baseline commit is evaluated first. It is the root node (`baseline`).
2. Each generation, a researcher agent reads the archive and notes and calls `autoresearch_submit_plan` with up to `candidatesPerGeneration` hypotheses. Each names a parent: `baseline`, `incumbent`, or any evaluated candidate.
3. One executor agent per hypothesis works in its own worktree cut from the parent commit (`c<generation>-<n>`). After every attempt the plugin runs the checks, commits, verifies protected paths, and evaluates. If the gain over the parent is not positive, the executor gets the scores and output tails and tries again, up to `attemptsPerCandidate`. The best attempt's commit is the candidate.
4. When the generation finishes, the best candidate is compared with the incumbent. At most one candidate is promoted per generation.

Generation state is `planning`, `executing`, `evaluated`, `committed`, saved after every transition. Run status is `running`, `paused`, `stopped`, `completed`, or `failed`.

Plugin restart turns every `running` run into `paused`, because its agents are gone. Resume continues the current generation: candidates without a score are redone from their parent, and planning restarts if no plan was stored. One controller owns a run at a time.

## Evaluator contract

The command runs through the shell with the candidate worktree as `cwd`, with these variables:

| Variable         | Meaning                                      |
| ---------------- | -------------------------------------------- |
| `PIMI_CANDIDATE` | Absolute path of the candidate worktree      |
| `PIMI_EVALUATOR` | Absolute path of the frozen evaluator folder |
| `PIMI_OUTPUT`    | Path the evaluator must write its result to  |
| `PIMI_REPEAT`    | Repeat number, starting at 1                 |

The output file is JSON: `{ "objective": number, "metrics"?: {...}, "summary"?: string, "valid"?: boolean, "failure"?: string }`. Exit code 0 with a finite `objective` and `valid` not false is a valid evaluation. Anything else makes the attempt invalid, with the reason shown in the UI. Stdout and stderr tails (8 KB each) are stored per evaluation. A timeout kills the whole process tree.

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
- The baseline is a commit. Uncommitted changes in your checkout are not part of it.
- `maxCostUsd` counts only what the provider reports. A provider that reports no cost counts as zero, so the limit cannot stop it. Turn and minute budgets always apply.
- Agents get the plan and report tools through the provider's Pimi tool catalog. A provider whose `pimiTools` policy disables them cannot run as researcher.
- The researcher and executor run in the provider's unattended mode (`isUnattended` from `providers.listModes`) unless you set `modeId`. A permission request ends the attempt as failed; the plugin cannot answer it.

## Noise rule

`gain` is the candidate mean minus the incumbent mean, signed so positive is better for the chosen direction. `noise` is the larger of the baseline's and the incumbent's standard deviation.

A candidate is promoted only if `gain > minGain` and `gain > noiseFactor * noise`. Equal never promotes. Confidence is `gain / noise`, empty when noise is 0. With `repeats: 1` the standard deviation is 0, so only `minGain` guards promotion.

## Budgets

Every agent turn counts. When `maxAgentTurns`, `maxCostUsd`, or `maxMinutes` is reached, running evaluations finish, no new generation or candidate starts, and the run completes with reason "budget".

## Finalize

`autoresearch.finalize.request` creates a branch (default `autoresearch/<name>-final`) holding one commit: the incumbent's tree on top of the baseline commit. It fails if the branch exists or no candidate beat the baseline. It uses `git commit-tree`, so nothing is checked out.

## Storage

`<plugin data dir>/runs/<runId>/` holds `run.json` (written through a temp file and rename), `notes.jsonl`, `evaluator/`, and `evals/<candidateId>/`. Deleting a run removes that folder and its `autoresearch/<runId>/*` branches. Delete is allowed only for stopped, completed, and failed runs.
