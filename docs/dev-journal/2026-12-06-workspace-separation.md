# Separate engine development from design work

6 December 2026 · MUS-5

The user requested a clean workspace, isolated engine/design work and PRs for reviewable changes. Before changing the original checkout, every nonignored file and recorded deletion was preserved in local recovery commit 82800c35523b99ec45ddc3a9df82e3e66113b40d on codex/archive-mixed-2026-12-06. Its 303 extant files were SHA-256 matched to the original checkout. The recovery branch is local-only and has a clean sibling worktree at musicai-worktrees/archive-mixed-2026-12-06. Ignored secrets, environments and generated runtime data were not added to the snapshot.

GitHub's merged flag on the earlier PR stack did not mean all changes reached main: #10 targeted the note branch, #11 the frontend branch and #12 the dependency branch. Main contained #9 only. PR #13 promotes the combined reviewed foundation, and PR #14 isolates the new timing work on that foundation. Neither includes design experiments or the held piano routes. The documentation PR is stacked on #14 so its engine journal/evidence links have an actual base.

The original folder becomes codex/design-workbench, with design fixture/component/CSS/reference changes recorded as a local WIP commit. It includes historical specimen captures for continued review; those captures and implementation styling are not approved or included in production PRs. The shared planning documentation may include stable user-supplied visual references and review rules without publishing the design implementation.

Optional-provider code, incomplete submission/job/client changes, the piano prototype and broad comment churn are retained in the recovery checkout, not silently discarded or passed off as ready features. A future ticket can extract owned paths or hunks from that recovery branch onto current main. Never replace an updated checkout with the entire snapshot. The initial change manifest remains a historical inventory; PLAN.md owns the new workspace layout and implementation sequence.

Fresh installs/checks/builds in the isolated foundation and engine worktrees passed under Node 22. The foundation has 13 frontend unit tests; the engine adds 11 for 24 total and passes 12 offline browser audio renders at 44.1/48 kHz. The foundation backend passed 51 fast tests and the provider import guard using the existing Python 3.11 environment, with one pre-existing invalid-escape docstring warning. These counts intentionally exclude held piano/pedal adapter tests. Hosted CI results and current PR state belong on the PRs; this journal does not imply they have merged.

See [current execution order and worktree ownership](../PLAN.md#current-execution-order-and-worktree-ownership) for the durable instructions and next engine/design boundaries.
