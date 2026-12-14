# Pumpdown Refrigeration

React + Vite app, Supabase (auth + database), Netlify (hosting + AI function).

## AI assistant setup (Netlify)
Site configuration -> Environment variables -> add:
- `ANTHROPIC_API_KEY` = your key from console.anthropic.com (keep it secret, never put it in the code)
- optional `AI_MODEL` (default `claude-sonnet-5-5`)

Then trigger a deploy. Until the key exists the chat falls back to basic answers.

## Database migrations (run in order in the Supabase SQL Editor)
v3, v4, v5, v6. Run a new migration BEFORE uploading the matching app version.
v6 adds controllers (max 5 per location) and a 12-rack cap per location.
Never re-run pumpdown-setup.sql once real customers exist.
