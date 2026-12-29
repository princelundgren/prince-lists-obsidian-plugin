---
status: building
verified: 2026-12-29
governs: [.github/workflows/ai-review.yml, .github/workflows/obsidian-review.yml, .github/workflows/oauth-proxy.yml]
---

# PrinceLists: the pull request review agent

[The main design](2026-10-20-prince-lists-design.md) has an agent give pull requests and issues a
first pass. This note covers pull requests, which get it now. Issues get it later; issue triage
has no design yet.

Decisions are marked **(owner)** and **(call)** as in the main design.

## What it does

- **Automatic review on ready pull requests.** `ai-review.yml` calls
  [prince-ai-review-workflow](https://github.com/princelundgren/prince-ai-review-workflow)
  at `v1` on every ready pull request push (`opened`, `synchronize`, `reopened`, `ready_for_review`),
  canceling an in-progress review on a new push. The called job runs only for the maintainer's
  account (id 4346800), skips a fork's, a draft and a bot's pull request, and never gates a merge.
- **No Claude workflows.** `claude.yml` (`@claude` mentions) was removed **(owner, 2026-11-25)**, and
  `claude-code-review.yml` was removed in `#618` **(owner, 2026-12-06)**, leaving `ai-review.yml`
  as the repository's pull request review workflow.
- **Forks get no review (owner, 2026-10-20).** The maintainer reviews a fork's pull request.
- **The review doesn't change code (call).** It only comments; it never commits or pushes.

## Why

- **One maintainer.** A first pass catches broken rules and drift from the design before the
  owner reads the change.
- **A shared review, not a copy (owner, 2026-11-18).** Several repositories use the same shared
  review workflow (`prince-ai-review-workflow` at `v1`), so a fix to it lands once and
  reaches this repository without a local workflow change.

## Trust model

The review's settings below are the shared workflow's (`v1`).

- **Who starts the review.** The shared workflow runs only for the maintainer's account
  (id 4346800) on ready pull requests from branches here, skipping drafts, forks and bots.
- **No approvals and no pushes.** The review only posts comments; it never approves, commits or
  pushes, and never gates a merge. The owner merges, or an agent the owner asks to.
- **Untrusted text.** The review reads the pull request's title, description, commit messages and
  diff, written by the maintainer. An external runner posts it with a token of the maintainer's, not
  the job's, which only reads the pull request. The model is never given a GitHub token and its only
  tool hands back its answer, so injected text can at most steer what the review says.

## Since going public (2026-10-22)

- **A ruleset for `main`** requires a pull request, squash merges, resolved review threads, the
  `ci` and `docs` checks on an up-to-date branch, and signed commits, and blocks force pushes and
  deletion. It has no bypass. Since 2026-10-28 it also requires CodeQL results with no error
  alerts and no high or critical security alerts, so auto-merge can't merge before CodeQL ends.
- **Auto-merge** is on (2026-10-28). A personal account's repository can't use a merge queue, so a
  pull request that falls behind `main` still needs its branch updated before it merges.
- **A ruleset for tags** covers creating, updating and deleting them, since a pushed tag starts
  the release workflow. Only the repository admin role bypasses it.
- **Actions** require approval for runs from outside contributors' fork pull requests, and allow
  only GitHub's own actions (not other verified creators) and the patterns below:
  - `princelundgren/prince-ai-review-workflow/*` for the AI pull request review
    (`ai-review.yml`).
  - `princelundgren/prince-ssm-secrets-action@*` and `aws-actions/configure-aws-credentials@*` for
    reading secrets from AWS SSM over OIDC inside the called review workflow.
  - `obsidianmd/obsidian-workflows@*` for the Obsidian community directory review check
    (`obsidian-review.yml`).
  - `opentofu/setup-opentofu@*` for validating and applying the OAuth proxy's OpenTofu
    configuration (`oauth-proxy.yml`).
  - `google-github-actions/auth@*` and `google-github-actions/setup-gcloud@*` for Google Cloud
    authentication and CLI steps when deploying the OAuth proxy (`oauth-proxy.yml`).
