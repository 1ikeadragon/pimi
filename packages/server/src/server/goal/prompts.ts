import type {
  GoalCommandCheck,
  GoalIteration,
  GoalState,
  GoalSteeringNote,
} from "@pimi/protocol/goal/types";

function formatCriteria(goal: GoalState): string {
  if (goal.criteria.length === 0) {
    return "(No explicit acceptance criteria were listed — satisfy the objective completely and verify your work.)";
  }
  return goal.criteria
    .map((criterion, index) => {
      const note = criterion.note ? ` — ${criterion.note}` : "";
      return `${index + 1}. [${criterion.status}] ${criterion.text}${note}`;
    })
    .join("\n");
}

function formatCommandChecks(checks: readonly GoalCommandCheck[]): string {
  if (checks.length === 0) return "";
  return checks
    .map((check) => {
      const status = check.passed ? "PASS" : `FAIL (exit ${check.exitCode ?? "timeout"})`;
      const tail = check.outputTail ? `\n\`\`\`\n${check.outputTail}\n\`\`\`` : "";
      return `- \`${check.command}\` -> ${status} (${Math.round(check.durationMs / 1000)}s)${tail}`;
    })
    .join("\n");
}

function formatPreviousIteration(prev: GoalIteration | undefined): string {
  if (!prev)
    return "This is iteration 1. Start by inspecting the repository and planning your first concrete increment.";
  const sections: string[] = [`## Handoff From Iteration ${prev.index}`];
  if (prev.checkpoint) {
    sections.push(`- **Summary:** ${prev.checkpoint.summary}`);
    sections.push(`- **Reported status:** ${prev.checkpoint.status}`);
    if (prev.checkpoint.nextStep) {
      sections.push(`- **Suggested next step:** ${prev.checkpoint.nextStep}`);
    }
    if (prev.checkpoint.blockers.length > 0) {
      sections.push(`- **Previous blockers:** ${prev.checkpoint.blockers.join("; ")}`);
    }
  }
  if (prev.diffStat) {
    sections.push(`### Files Changed In Iteration ${prev.index}\n\`\`\`\n${prev.diffStat}\n\`\`\``);
  }
  if (prev.commandChecks.length > 0) {
    sections.push(`### Verification Command Results\n${formatCommandChecks(prev.commandChecks)}`);
  }
  if (prev.verdict) {
    sections.push(
      `### Independent Verifier Verdict (${prev.verdict.approved ? "APPROVED" : "REJECTED"})`,
    );
    sections.push(prev.verdict.summary);
    if (prev.verdict.blockingIssues.length > 0) {
      sections.push(
        "**Blocking issues to fix:**\n" +
          prev.verdict.blockingIssues.map((issue) => `- ${issue}`).join("\n"),
      );
    }
    if (prev.verdict.suggestedNextStep) {
      sections.push(`**Verifier suggested next step:** ${prev.verdict.suggestedNextStep}`);
    }
  }
  if (prev.error) {
    sections.push(`### Previous Iteration Error\n${prev.error}`);
  }
  return sections.join("\n\n");
}

function formatSteering(notes: readonly GoalSteeringNote[]): string {
  if (notes.length === 0) return "";
  return [
    "## NEW USER STEERING (HIGHEST PRIORITY — FOLLOW THESE INSTRUCTIONS)",
    ...notes.map((note) => `- [${note.createdAt}] ${note.text}`),
  ].join("\n");
}

export function buildWorkerPrompt(input: {
  goal: GoalState;
  iterationIndex: number;
  pendingSteering: readonly GoalSteeringNote[];
  lastIteration?: GoalIteration;
  cumulativeDiffStat?: string;
}): string {
  const { goal, iterationIndex, pendingSteering, lastIteration, cumulativeDiffStat } = input;
  const remaining = goal.config.maxIterations - iterationIndex;

  const blocks: string[] = [
    `# Goal Mode — Worker Iteration ${iterationIndex} of ${goal.config.maxIterations} (${remaining} remaining after this)`,
    "You are running in a **fresh context window** to prevent context rot. All durable state is on disk in the repository and in this brief.",
    `## Objective\n${goal.config.objective}`,
    `## Acceptance Criteria\n${formatCriteria(goal)}`,
  ];

  const needsAutoSetup = goal.criteria.length === 0 || goal.config.verifyCommands.length === 0;

  if (needsAutoSetup) {
    blocks.push(
      [
        "## Automatic Goal Setup (Action Required First)",
        "The user gave a plain-English goal without manually filling out acceptance criteria or verification commands.",
        "Inspect the repository right away (README, package.json, pyproject.toml, Cargo.toml, Makefile, tests, linters, typecheckers) and call `goal_configure` to set:",
        "- Concrete, independently verifiable `acceptanceCriteria` derived from the user's objective and notes.",
        "- Real `verifyCommands` (e.g. test suite, typecheck, build, or targeted benchmark scripts) that must all exit 0 before completion.",
        "- A crisp short `title` if helpful.",
        "Then proceed directly with implementing the work in this same iteration.",
      ].join("\n"),
    );
  }

  if (goal.config.verifyCommands.length > 0) {
    blocks.push(
      "## Automated Verification Commands (Must All Pass)\n" +
        goal.config.verifyCommands.map((cmd) => `- \`${cmd}\``).join("\n"),
    );
  }

  if (goal.config.contextNotes?.trim()) {
    blocks.push(`## Additional Context\n${goal.config.contextNotes.trim()}`);
  }

  if (pendingSteering.length > 0) {
    blocks.push(formatSteering(pendingSteering));
  }

  blocks.push(formatPreviousIteration(lastIteration));

  if (cumulativeDiffStat?.trim()) {
    blocks.push(`## Cumulative Changes Since Base\n\`\`\`\n${cumulativeDiffStat.trim()}\n\`\`\``);
  }

  blocks.push(
    [
      "## Operating Rules",
      "1. **Work on the real files in this working directory** and leave the repo in a clean, runnable state before ending the iteration.",
      "2. **Do not game verification.** Never weaken, skip, delete, or hardcode tests or verification commands just to make them pass.",
      "3. **Do not spin.** If an approach fails twice for the same root cause, diagnose why and try a genuinely different strategy — or mark status `blocked` with a crisp explanation of what human decision, credential, or missing dependency is needed.",
      "4. **Honor plain-English steering.** If user steering asks to adjust criteria, checks, or limits, call `goal_configure` to update them cleanly.",
      "5. **Verify before claiming done.** Run the relevant checks yourself before setting status `ready_for_verification`. An independent verifier will audit your diff and re-run every verification command.",
      "6. **End this iteration by calling `goal_checkpoint` exactly once.** (If `goal_checkpoint` is not directly listed in your tool list, call it via `call_pimi_tool` or inspect the `goals` group via `pimi_tools`.)",
      '   - Use `status: "continue"` if you made concrete progress and want a fresh next iteration.',
      '   - Use `status: "ready_for_verification"` ONLY when every acceptance criterion is satisfied and all verification commands pass.',
      '   - Use `status: "blocked"` if human input, credentials, or an external prerequisite is required.',
    ].join("\n"),
  );

  return blocks.join("\n\n");
}

export function buildVerifierPrompt(input: {
  goal: GoalState;
  iteration: GoalIteration;
  diffStat: string;
  diffBody: string;
}): string {
  const { goal, iteration, diffStat, diffBody } = input;
  const blocks: string[] = [
    `# Goal Mode — Independent Verification (Iteration ${iteration.index})`,
    "You are an **independent, skeptical verifier**. You did NOT write this code. Your job is to determine whether the repository genuinely satisfies every acceptance criterion and the user's objective.",
    "Do NOT edit repository files. Do NOT trust the worker's summary without inspecting the actual code and evidence.",
    `## Objective\n${goal.config.objective}`,
    `## Acceptance Criteria\n${formatCriteria(goal)}`,
  ];

  if (iteration.checkpoint) {
    blocks.push(
      `## Worker's Claimed Summary\n${iteration.checkpoint.summary}\nFiles claimed touched: ${iteration.checkpoint.filesTouched.join(", ") || "(none listed)"}`,
    );
  }

  if (iteration.commandChecks.length > 0) {
    blocks.push(
      `## Automated Verification Commands Already Executed\n${formatCommandChecks(iteration.commandChecks)}`,
    );
  }

  if (diffStat.trim()) {
    blocks.push(`## Diff Stat Against Base\n\`\`\`\n${diffStat.trim()}\n\`\`\``);
  }

  if (diffBody.trim()) {
    blocks.push(`## Diff Excerpt\n\`\`\`diff\n${diffBody.trim()}\n\`\`\``);
  }

  blocks.push(
    [
      "## Verification Checklist",
      "1. Read the changed files directly and check every acceptance criterion against actual behavior — look for stubs, TODOs, hardcoded returns, skipped tests, or missing edge cases.",
      "2. Run read-only inspection commands or extra test/edge-case commands if helpful, without leaving modifications behind.",
      "3. Approve ONLY if every acceptance criterion is truly met with concrete evidence. If anything is missing, broken, or suspicious, reject with specific, actionable `blockingIssues` and a `suggestedNextStep`.",
      "4. **Call `goal_submit_verification` exactly once** with your structured verdict. (If `goal_submit_verification` is not directly listed, call it via `call_pimi_tool` or inspect the `goals` group via `pimi_tools`.) Ending without calling `goal_submit_verification` counts as a rejection.",
    ].join("\n"),
  );

  return blocks.join("\n\n");
}
