# Neptune AI: Code and Connected Tools Roadmap

## Product direction

Neptune is moving away from media generation and toward a coding-capable AI workspace inspired by useful workflows in Claude Code, ChatGPT Codex and Gemini. The goal is to help users understand, plan, build, test and maintain software, with connected tools that users explicitly authorize.

## Product principles

- Keep existing Neptune chat, accounts, memory, voice and file analysis.
- Do not generate images, video, music or GIFs. Existing historical media remains viewable where available.
- Never expose provider keys or connected-service tokens in the browser.
- Require explicit user approval before repository writes, pull request creation, merges, deployments or other consequential actions.
- Keep each user's connected accounts and repositories isolated.
- Show tool activity, changed files, test results and errors clearly.

## Roadmap

### Stage 1: Code-first workspace
- Remove media generation entry points and automatic image-intent routing.
- Add a dedicated developer workspace preset with developer instructions and agent planning enabled.
- Preserve file attachments for code, documentation and visual analysis.

### Stage 2: Plugin foundation
- [x] Add a plugin catalog and per-user connection state.
- [ ] Define a server-side tool registry with input validation, scopes, timeouts and audit events.
- [x] Add GitHub connect and disconnect routes with per-user OAuth state.
- [x] Store GitHub OAuth tokens encrypted at rest using AES-GCM. Never store provider tokens in localStorage.
- [ ] Add token revocation and permission-review UI.

### Stage 3: GitHub integration
- [x] OAuth connect using a dedicated GitHub OAuth App.
- [x] List repositories authorized by the connected GitHub account.
- [x] Read repository files, branches, commits, issues and pull requests inside Neptune with bounded file previews.
- [x] Add a repository-scoped code search endpoint; in-app search controls remain to be added.
- [ ] Create feature branches and propose file changes.
- [ ] Require confirmation before commits, PR creation, merges or issue changes.

**Permission note:** the current OAuth App flow requests read:user and repo so private repositories are visible. The OAuth App repo scope is broad and includes write permission at the token level; Neptune's current UI only lists repositories and does not expose write actions. A GitHub App with narrower, repository-selected permissions is preferred before enabling writes.

### Stage 4: Coding agent
- Add a bounded tool-call loop with visible progress and cancellation.
- Support repository-aware planning, code review, debugging and multi-file edits.
- Run syntax checks and project tests in an isolated execution environment.
- Return diffs and test output before applying changes.
- Never claim a command, test, commit or deployment succeeded unless its result confirms it.

### Stage 5: More integrations
- Google Drive and Docs for project documents.
- Gmail and Calendar for work coordination.
- Cloudflare for Worker, Pages and deployment diagnostics.
- Add integrations only when authentication, permissions and useful tool actions are implemented.

### Stage 6: Reliability and release
- [x] Add server-side point metering for coding and higher-compute requests.
- [x] Add a per-user points ledger and refund failed AI requests.
- [x] Add a Points & Rewards settings panel and explain task pricing.
- [ ] Select an ad provider and verify completed video views with signed server callbacks before issuing rewards. Google Ad Manager supports opt-in rewarded web inventory and documents server-side verification callbacks; its public web documentation does not yet specify enough callback-signature details for us to safely implement credit grants. AppLixir is a web-first alternative, but its FAQ states a 100,000 monthly-impression qualification threshold. Keep rewards disabled until the selected provider and verification contract are confirmed.
- [ ] Add per-user rate limits, tool budgets and action logs.
- Add integration-specific tests and security checks.
- Test guest, signed-in and disconnected-account paths.
- Add clear integration status and recovery flows.

## Required configuration before GitHub can connect

Create a dedicated GitHub OAuth App for Neptune. Set its callback URL to https://my-ai-assistant.rulemoni8.workers.dev/api/plugins/github/callback. Configure GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GITHUB_REDIRECT_URI, and PLUGIN_TOKEN_ENCRYPTION_KEY as Cloudflare Worker secrets. The encryption key must be 32 random bytes encoded as Base64. Do not reuse the Supabase service role key or expose any secret in frontend code.

The GitHub OAuth App currently requests read:user and repo to support private repositories. This is broader than the current read-only repository browser needs; move to a GitHub App with repository-level read permissions before enabling writes.

## Current implementation status

- Media generation disabled at the API boundary.
- Code workspace preset added to the frontend.
- Server-side point metering and per-user points ledger added. Plain chat remains free; code and higher-compute tasks cost 1–5 points based on task features. Failed AI requests are refunded.
- Points & Rewards panel added. Ad rewards are not active until a suitable provider with verifiable completion callbacks is selected.
- GitHub OAuth connection, AES-GCM token storage, connection status, disconnect and repository listing implemented. Requires Cloudflare secrets before users can connect.
- GitHub read-only repository browser now supports folders, bounded text-file previews, branches, commits, open issues and pull requests. Repository writes, token revocation UI, tool registry and isolated code execution remain future stages.
