# Pumpdown Refrigeration

React + Vite app, Supabase (auth + database), Netlify (hosting + AI function).

## AI assistant setup (Netlify)
Site configuration -> Environment variables -> add:
- `ANTHROPIC_API_KEY` = your key from console.anthropic.com (keep it secret, never put it in the code)
- optional `AI_MODEL` (default `claude-sonnet-5-5`)

Then trigger a deploy. Until the key exists the chat falls back to basic answers.

## Database migrations (run in order in the Supabase SQL Editor)
v3, v4, v5, v6, v7. Run a new migration BEFORE uploading the matching app version.
v6 added controllers (no longer used by the app). v7 replaces its caps with circuit caps:
200 circuits per location plus a pooled total per plan (600 / 1,800 / 6,000), and adds report counts.

## Elevation from address
`netlify/functions/elevation.mjs` (path /api/elevation): US Census geocoder (OpenStreetMap backup) then USGS elevation (Open-Meteo backup). No keys needed. Signed-in users only.
Never re-run pumpdown-setup.sql once real customers exist.
