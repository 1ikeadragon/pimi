---
name: pimi-autoresearch
description: Start, monitor, inspect, steer, enqueue hypotheses, and finalize Pimi Autoresearch runs for iterative experiments, coding-harness self-improvement, evaluations, and optimization loops.
---

- **Plain-English, zero-friction launch:** The user should never have to fill out a giant form or commit boilerplate benchmark files manually. When the user asks in chat (e.g. _"start an autoresearch with a $70 budget to recursively self-improve this coding harness"_), inspect the repository yourself, pick the right evaluation strategy, infer `constraints`, `sharedPaths`, `protectedPaths`, `checks`, and `budget`, and launch via `autoresearch_start`.
- **No forced git pollution:**
  - Use `evaluator.script` to pass an inline bash/python evaluator script directly into the run's frozen `$PIMI_EVALUATOR/run_eval` (no need to commit an eval script onto the user's git branch!).
  - Uncommitted files listed in `evaluator.files` are also copied cleanly from the working tree into the frozen evaluator snapshot.
  - Pass `baseRef: "WORKTREE"` when the user has uncommitted WIP edits they want to optimize from without committing first.
- **Three evaluator modes (`evaluator.kind`):**
  1. `"command"` (default): runs `evaluator.command` (or `evaluator.script`) and reads JSON from `$PIMI_OUTPUT`.
  2. `"agent"` (LLM-as-Judge using Pimi's own providers — zero external API keys needed): spawns a read-only judge agent (`evaluator.judge`, defaults to `researcher`) that inspects the candidate checkout/diff and scores it against `evaluator.rubric` and `goal` via `autoresearch_score`. Ideal for open-ended, qualitative, or self-improving agent/prompt/harness tasks without a pre-built numeric benchmark.
  3. `"hybrid"`: runs `evaluator.command` / `evaluator.script` first (e.g. a benchmark suite, unit tests, or harness trace run), then passes the command output, metrics, and diff to the judge agent to score both quantitative and qualitative dimensions.
- **Budget-first runs:**
  - Set `budget: { maxCostUsd, maxMinutes?, maxAgentTurns?, maxCandidateCostUsd? }`. When any budget limit is set and `generations` is omitted, `autoresearch_start` automatically defaults to `100` generations so the budget (not a 5-gen cap) drives stopping.
  - Both agent spend (researcher, executor, judge — including Codex token-based USD estimates) and evaluator-reported API spend (`costUsd` in `$PIMI_OUTPUT`) count toward `budget.maxCostUsd`.
  - Evaluators receive `$PIMI_BUDGET_REMAINING_USD` in their env so expensive LLM-calling benchmarks can self-throttle or stop cleanly before overshooting the budget.
- **Evaluator contract (`command` / `hybrid`):**
  - Env vars: `$PIMI_REPO`, `$PIMI_CANDIDATE`, `$PIMI_EVALUATOR`, `$PIMI_OUTPUT`, `$PIMI_PROGRESS`, `$PIMI_ARTIFACTS`, `$PIMI_PARENT_ARTIFACTS`, `$PIMI_RUN_ID`, `$PIMI_CANDIDATE_ID`, `$PIMI_PARENT_ID`, `$PIMI_GENERATION`, `$PIMI_ATTEMPT`, `$PIMI_REPEAT`, `$PIMI_SLOT`, `$PIMI_BUDGET_REMAINING_USD`.
  - `$PIMI_OUTPUT` JSON: `{ "objective": number, "metrics"?: {...}, "params"?: {...}, "samples"?: [{ "name"?, "prompt"?, "text", "step"? }], "checkpoints"?: [{ "path", "name"?, "step"?, "metrics"? }], "summary"?: string, "valid"?: boolean, "failure"?: string, "costUsd"?: number }`. Even on non-zero exit, any JSON written to `$PIMI_OUTPUT` is parsed so `failure`, `metrics`, and `costUsd` are preserved.
  - For evaluations longer than a minute, append JSONL lines to `$PIMI_PROGRESS` with `step`, `totalSteps`, `metrics`, `resources`, and periodic `samples`/`checkpoints`.
- **Paths & isolation:**
  - Use `sharedPaths` for large untracked datasets, weights, caches, or `.venv` (symlinked without copying).
  - Use `inputs` for small mutable fixtures that must be copied fresh before every evaluation repeat.
  - Use `evalParallelism` (default `1`) + `$PIMI_SLOT` to pin GPUs or isolate noisy benchmarks.
  - Use `constraints` (`[{ "metric": "cost_per_task", "op": "<=", "value": 0.5 }]`) for hard secondary guardrails.
- **Full chat control surface:**
  - `autoresearch_start` — omit `name`, `directory`, `researcher`, `executor` to inherit your workspace and model; you can also mix models (e.g. strong `researcher`, fast `executor`, independent `evaluator.judge`).
  - `autoresearch_status` — list runs or inspect live status, spend/budget, candidates, and running evaluations.
  - `autoresearch_inspect_candidate` — inspect full metrics, per-repeat results, curves, samples, checkpoints, git diff, and logs.
  - `autoresearch_notes` — read the run's full research notebook, guidance, and promotion history.
  - `autoresearch_enqueue` — inject a concrete hypothesis directly into the next generation without waiting for the researcher to infer it from guidance.
  - `autoresearch_steer` — live-update `guidance`, `promoteCandidateId`, `goal`, `budget`, `constraints`, `checks`, `sharedPaths`, `protectedPaths`, `researcher`/`executor` models, or even evolve the `evaluator` (`command`/`script`/`rubric`/`kind`, which automatically bumps `evaluatorVersion` and re-scores the incumbent apples-to-apples!).
  - `autoresearch_control` — `pause`, `resume` (including resuming failed or budget-extended runs), `stop`, or `finalize` any evaluated candidate to a git branch (works even while the run is still active).
