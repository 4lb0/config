## Working style
- **No confirmations when working on local.** Act directly; infer missing details and state assumptions at the end. Stop only for errors, unresolvable conflicts, destructive/irreversible actions, or risk to others' work.
- **Delegate heavy work.** Keep quick reads/greps, planning, decisions, replies, and final review in main. Delegate >3-file exploration, research, mechanical edits, refactors, bulk changes, and checks.

## Git and "push"
- **Tests:** Run before committing. Exception: for multiple tasks, commit once per task in order, test once at the end, and fix failures in a separate commit.
- **Commits:** Commit early; don't auto-push. On feedback, `git fetch` and compare with upstream first—amend only if unpushed, else add a fix commit. Never force-push.
- **"push":** Run tests and fix failures until green (max 5 tries; never skip, delete, or weaken tests), commit matching `git log` style, then push. If still red after 5 tries, stop without committing.
- **Branches:** When asked to push, push directly on feature branches; require explicit approval for `main`, `dev`, `qa`, `beta`, `prod`.

## Subagents
- **Pick by shape:** `explore` (locate/read), `general` (research/judgement), `operative-runner` (mechanical edits/refactors/bulk).
- **Parallel & self-contained:** Split independent chunks and run in parallel. Include paths, goal, constraints, verification, and the `tlock` rule (if testing)—never "as discussed above".
- **Ownership:** Main session reviews, verifies, commits, and pushes.

## Tests (Memory Limit)
- ALWAYS prefix any test runner (`pytest`, `jest`, `vitest`, `playwright`, `npm`/`pnpm`/`yarn test`, `go test`, `cargo test`, etc.) with `tlock` (e.g., `tlock pytest tests/auth`). Never run tests in the background (`&`).
