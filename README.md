# Pumpdown Refrigeration

React + Vite app, Supabase (auth + database), Netlify (hosting + AI function).

## AI assistant setup (Netlify)
Site configuration -> Environment variables -> add:
- `ANTHROPIC_API_KEY` = your key from console.anthropic.com (keep it secret, never put it in the code)
- optional `AI_MODEL` (default `claude-sonnet-5-5`)

Then trigger a deploy. Until the key exists the chat falls back to basic answers.

## Database migrations (run in order in the Supabase SQL Editor)
v3, v4, v5, v6, v7, v8. Run a new migration BEFORE uploading the matching app version.
v6 added controllers (no longer used by the app). v7 replaces its caps with circuit caps:
200 circuits per location plus a pooled total per plan (600 / 1,800 / 6,000), and adds report counts.

## Email invites (Netlify environment variable)
`netlify/functions/send-invite.mjs` (path /api/send-invite) emails the invite link through Resend.
Add `RESEND_API_KEY` (a Resend key with sending access; keep it secret, never in the code).
Optional: `INVITE_FROM` (default "Pumpdown Refrigeration <no-reply@pumpdownrefrigeration.net>"), `APP_URL`.
Without the key, the app says email isn't set up and the copy-link and text options still work.

## Notes
- v8 adds Updates (notes + photos per case/RTU; private `case-photos` storage bucket), refrigerant per rack, and invite send tracking.
- Elevation is no longer stored; the assistant asks for it when a pressure calculation needs it.
- The website link in the header is the SITE_URL constant at the top of src/App.jsx.
