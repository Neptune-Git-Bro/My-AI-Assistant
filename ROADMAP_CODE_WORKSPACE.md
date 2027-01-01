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
- Add a plugin catalog and per-user connection state.
- Define a server-side tool registry with input validation, scopes, timeouts and audit events.
- Add connect, disconnect and permission-review flows.
- Store OAuth tokens encrypted at rest. Never store provider tokens in localStorage.

### Stage 3: GitHub integration
- OAuth connect using a dedicated GitHub OAuth App or GitHub App.
- List only repositories the user authorizes.
- Read repository files, branches, commits, issues and pull requests.
- Search code and inspect project structure.
- Create feature branches and propose file changes.
- Require confirmation before commits, PR creation, merges or issue changes.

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
- Add per-user rate limits, tool budgets and action logs.
- Add integration-specific tests and security checks.
- Test guest, signed-in and disconnected-account paths.
- Add clear integration status and recovery flows.

## Required configuration before GitHub can connect

A dedicated GitHub OAuth App or GitHub App must be created for Neptune. Its client ID and client secret must be configured as Cloudflare Worker secrets. A separate encryption secret is also required before storing user access tokens. Do not reuse the Supabase service role key or expose any secret in frontend code.

## Current implementation status

- Media generation disabled at the API boundary.
- Code workspace preset added to the frontend.
- GitHub OAuth, plugin registry and isolated code execution are not yet enabled. They require the security and account-connection work described above.
