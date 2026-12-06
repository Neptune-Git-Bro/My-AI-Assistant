NEPTUNE AI — VOICE SELECTION UPDATE

Files in this package:
- index.html: replace the existing frontend HTML file (in your public/static assets folder).
- worker.js: replace the existing Cloudflare Worker file.

The update adds male/female voice selection, a list of supported Gemini prebuilt voices, local device preference saving, and applies the selected voice to Preview, read-aloud, and live voice chat.

No new Cloudflare secrets or Supabase SQL changes are required.

Important: deploy BOTH files together. The Worker accepts only the supported prebuilt voice names and keeps Achird as the default if an unknown value is sent.
