---
name: pimi-autoresearch
description: Start, monitor, inspect, steer, and finalize Pimi Autoresearch runs for iterative experiments, model training, evaluations, and optimization loops.
---

- Autoresearch grows a tree of git-worktree candidates across generations. A researcher agent proposes hypotheses, executors implement them in isolated worktrees, and a frozen evaluator scores each candidate.
- Before calling `autoresearch_start`, verify the repo has a clean committed baseline (`baseRef`, default `HEAD` — uncommitted changes are not included) and an evaluator command that writes JSON to `$PIMI_OUTPUT`.
- Evaluator env vars: `$PIMI_REPO`, `$PIMI_CANDIDATE`, `$PIMI_EVALUATOR`, `$PIMI_OUTPUT`, `$PIMI_PROGRESS`, `$PIMI_ARTIFACTS`, `$PIMI_PARENT_ARTIFACTS`, `$PIMI_RUN_ID`, `$PIMI_CANDIDATE_ID`, `$PIMI_PARENT_ID`, `$PIMI_GENERATION`, `$PIMI_ATTEMPT`, `$PIMI_REPEAT`, `$PIMI_SLOT`.
- `$PIMI_OUTPUT` JSON: `{ "objective": number, "metrics"?: {...}, "params"?: {...}, "samples"?: [{ "name"?, "prompt"?, "text", "step"? }], "checkpoints"?: [{ "path", "name"?, "step"?, "metrics"? }], "summary"?: string, "valid"?: boolean, "failure"?: string }`. On divergence or invalid runs, write `{ "valid": false, "failure": "..." }` (`objective` may be omitted).
- For evaluations longer than a minute, append JSONL lines to `$PIMI_PROGRESS` every few seconds with `step`, `totalSteps`, `metrics`, `resources` (for example `gpu_util`, `vram_gb`, `gpu`), and periodic `samples` and `checkpoints`. Use stable sample `name` keys across candidates so the UI aligns outputs side by side.
- Use `sharedPaths` for large untracked datasets, model weights, caches, or virtual environments (symlinked without copying). Reserve `inputs` for small mutable fixtures that must be copied fresh before every evaluation.
- Set `evalParallelism` to match available GPUs or clean benchmark slots (defaults to `1` to avoid GPU OOM and CPU contention) and pin devices with `CUDA_VISIBLE_DEVICES=$PIMI_SLOT`. Keep `repeats: 1` for deterministic or expensive training runs; set `repeats: 3+` for noisy benchmarks.
- Use `constraints` (`[{ "metric": "vram_gb", "op": "<=", "value": 80 }]`) for hard guardrails that invalidate candidates violating secondary metrics without losing their logged curves or diagnostics.
- Omit `researcher` and `executor` in `autoresearch_start` to default to your own provider/model, or pass explicit `provider/model` selections.
- Use `autoresearch_status` to check progress and live evaluations, `autoresearch_inspect_candidate` to read full curves, samples, metrics, diffs, and logs, `autoresearch_steer` to send pinned guidance, manually promote a candidate, or adjust generations/concurrency/timeouts/budget live, and `autoresearch_control` to pause, resume, stop, or finalize any evaluated candidate to a branch.
