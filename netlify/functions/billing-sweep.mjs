// Runs every hour: cancels any leftover subscription the database queued (for example if someone closed the
// page right after joining a team). Nothing here is reachable from the web.
import { processCancelQueue } from "./_lib/billing.mjs";

export default async () => {
  try { const r = await processCancelQueue(null); if (r.found) console.log("billing sweep:", JSON.stringify(r)); }
  catch (e) { console.error("billing sweep failed:", e.message); }
  return new Response("ok");
};

export const config = { schedule: "@hourly" };
