// One-off after the phone format change: recomputes phone hashes of prize wheel leads.
//
//   node scripts/rehash-lead-phones.js            # DRY RUN - prints what it would do, writes nothing
//   node scripts/rehash-lead-phones.js --apply    # does it
//
// Safe to run twice. Only ids are printed, never a phone number.
// Take a backup before --apply on production: `node scripts/backup.js`.
import mongoose from "mongoose";

mongoose.set("autoIndex", false);

const { withDb } = await import("./_bootstrap.js");
const apply = process.argv.includes("--apply");

await withDb("rehash-lead-phones", async () => {
  const { rehashLeadPhones } = await import("../src/services/wheel.service.js");
  const result = await rehashLeadPhones({ apply });
  const say = (msg) => console.log(`${apply ? "[APPLY]" : "[DRY RUN]"} ${msg}`);

  say(`leads=${result.total}, ${apply ? "updated" : "to update"}=${result.changed}, unreadable=${result.unreadable}, duplicates=${result.duplicates.length}`);
  for (const d of result.duplicates) say(`same phone on one wheel: lead ${d.id} = lead ${d.sameAs} (left unchanged)`);
  if (!apply) say("nothing written. Run with --apply to save.");
});
