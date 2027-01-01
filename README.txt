NEPTUNE AI
Project scope, architecture and delivery roadmap

PRODUCT BOUNDARY
Neptune AI is the only product in this repository. Do not modify Neptune Wallet UI,
database tables, records, authentication settings, functions or policies.

CURRENT ARCHITECTURE
- Frontend: public/index.html
- API and AI orchestration: worker.js on Cloudflare Workers
- Authentication: the existing Supabase Auth project
- Neptune AI profiles, credits, chat history, saved memory, guest usage and voice
  usage: the isolated Cloudflare D1 database
- Private generated images: the existing Neptune AI private media bucket in Supabase
- Image model: Gemini Nano Banana 2.1
- Production Worker: my-ai-assistant
- Development work: branch neptune-identity-cleanup-20261216 and its isolated Preview D1

PRODUCT ROADMAP

1. Reliability and core interface
- Preserve the established Neptune home screen rather than repeatedly redesigning it.
- Keep Response, Specialist and Agent Mode controls in the sidebar.
- Keep the message composer visible and usable on desktop and mobile.
- Make the guest status fit narrow screens and clearly explain temporary guest access.
- Do not show unfinished media tools as available features.

2. Core assistant experience
- Reliable chat with conversation context.
- File and image attachments.
- Web search when requested or enabled.
- Automatic, Quick, Balanced and Deep Think response modes.
- Specialist roles and Agent Mode.
- Clear errors and recovery when a provider or service is unavailable.

3. Accounts and persistence
- Supabase Auth for sign-in and account identity.
- Account-isolated D1 profiles, credits, chat history and saved memory.
- Temporary guest chat with server-enforced limits.
- Account-scoped voice usage limits.
- Safe credit spending and refunds.
- Private media paths and signed URL renewal.

4. Image and voice
- Gemini Nano Banana 2.1 image generation.
- Store generated images privately under the verified account.
- Natural voice input, transcription and spoken replies.
- Keep music, video and GIF generation hidden until their providers and complete
  end-to-end flows are actually configured and tested.

5. Security and quality assurance
- Verify account isolation and authorization on every private API.
- Test credit spending, refunds, guest limits, voice limits and account deletion.
- Ensure account deletion removes only Neptune AI data and that user's own media.
- Never change shared Supabase Auth or Neptune Wallet resources as part of Neptune AI.
- Run automated tests, Worker syntax checks and real browser/device tests.

6. Preview and release
- Make and verify changes on the development branch first.
- Use the isolated Preview D1 database for preview testing.
- Confirm preview secrets and live API integrations before claiming a feature works.
- Do not merge the development pull request or deploy production without explicit
  approval.

CURRENT STATUS (2027-01-01)
- Development PR #1 was merged after explicit user approval.
- Development PR #1 was merged after explicit user approval.
- Production Worker deployment completed successfully on 2027-01-01 at 11:38 UTC.
- Production Worker: https://my-ai-assistant.rulemoni8.workers.dev
- The deployed Worker is confirmed to have the NEPTUNE_DB binding connected to
  neptune-ai-db, alongside the static assets binding.
- Latest production workflow completed successfully; all 81 automated tests passed.
- Production D1 contains the four Neptune AI tables with columns matching the
  current schema migration.
- GitHub's Cloudflare token lacks D1 API authorization (error 7403). Automatic
  D1 migration is temporarily disabled in the deploy workflow. Future D1 schema
  changes must be applied separately until that token is granted D1 Read and D1 Write.
- Live authenticated Worker-to-D1 flows and real browser/device end-to-end testing
  remain outstanding.

Do not mark the project complete based on static checks alone. Record the result of
each live integration and browser test before moving to production.
