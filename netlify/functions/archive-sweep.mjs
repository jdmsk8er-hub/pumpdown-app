// Runs every hour: permanently removes deleted locations whose 30 days are up (or that someone chose to delete forever).
// Photos go first, then the saved copy, so a failed photo delete is simply tried again next hour. Not reachable from the web.
import { svcRpc, deletePhotos } from "./_lib/supa.mjs";

export async function sweepArchive() {
  const list = (await svcRpc("archive_expired")) || [];
  let done = 0;
  for (const d of list) {
    try {
      // only ever touch files inside this location's own folder
      const files = (d.photos || []).filter((p) => typeof p === "string" && p.startsWith(`${d.id}/`));
      for (let i = 0; i < files.length; i += 100) await deletePhotos(files.slice(i, i + 100));
      await svcRpc("archive_purge", { p_id: d.id });
      done++;
    } catch (e) { console.error("archive sweep: one location failed:", e.message); }
  }
  return { found: list.length, done };
}

export default async () => {
  try { const r = await sweepArchive(); if (r.found) console.log("archive sweep:", JSON.stringify(r)); }
  catch (e) { console.error("archive sweep failed:", e.message); }
  return new Response("ok");
};

export const config = { schedule: "@hourly" };
