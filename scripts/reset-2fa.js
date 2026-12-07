import { withDb } from "./_bootstrap.js";
import User from "../src/models/user.model.js";
import twoFactorService from "../src/services/two-factor.service.js";
import { logInfo } from "../src/utils/logger.util.js";

// Hitan reset dvostepene provere sa servera (izgubljen telefon i kodovi za oporavak, a nema drugog
// admina). Upotreba: npm run admin:reset-2fa -- email@primer.rs
// Briše tajnu i kodove za oporavak i opoziva sve sesije i tokene tog naloga; pri sledećoj prijavi
// nalog ponovo uključuje 2FA.

const email = process.argv[2];
if (!email) {
  console.error("Upotreba: npm run admin:reset-2fa -- email@primer.rs");
  process.exit(1);
}

withDb("reset-2fa", async () => {
  const user = await User.findOne({ email: String(email).trim().toLowerCase() }).select("_id email");
  if (!user) throw new Error(`Nalog "${email}" ne postoji`);
  await twoFactorService.resetForUser(user._id);
  logInfo("[reset-2fa] Dvostepena provera resetovana", { email: user.email });
  console.log(`Dvostepena provera za ${user.email} je resetovana.`);
});
