NEPTUNE PATCH — ACCOUNT PRIVACY + VOICE AUTH

Files:
- index.html
- worker.js

What changed:
1. Browser data (chats, workspaces, memories, gallery, custom instructions, and voice preference) is now stored separately for each signed-in Supabase user.
2. Existing legacy browser data is migrated once to the first account that signs in on that device. Other accounts start with their own empty data.
3. Signing out switches to a separate guest storage area; it does not display the previous account's chats.
4. The voice endpoint now checks the current Supabase token with a normalized project URL and returns a safe diagnostic reason when authentication fails.
5. The frontend refreshes the Supabase session before requesting natural TTS audio.

Deployment:
- Replace the existing frontend index.html with this index.html.
- Replace the existing Cloudflare Worker source with this worker.js and deploy it.
- Keep the existing Cloudflare environment variables and secrets. Do not paste secret keys into the frontend.

Important:
- The first account that signs in after this update will receive the old shared browser data. That preserves the existing conversations on the device.
- Other accounts will not receive that data.
