#!/usr/bin/env node
// PreToolUse (Bash): zaustavlja komande koje bi otvorile pravi .env ili pokrenule skripte sa produkcionim podešavanjima.
// .env.test i .env.example su dozvoljeni. Read/Edit pravila u settings.json pokrivaju alate za fajlove, ovo pokriva shell.
import { readFileSync } from "node:fs";

let command = "";
try {
  command = String(JSON.parse(readFileSync(0, "utf8"))?.tool_input?.command ?? "");
} catch {
  process.exit(0);
}

// ".env" kao zaseban naziv fajla (cat .env, ./.env, --env-file=.env, .env*), ne process.env niti .env.test/.env.example
const REAL_ENV = /(?:^|[\s"'`=:<>(/@{,])\.env(?!\.(?:test|example)\b)(?:\.[\w-]+|\*|\?)?(?=$|[\s"'`;|&)<>},:])/;
const PRODUCTION = /NODE_ENV=production|npm (?:run )?start\b(?!-)|npm run (?:report:|backup:|admin:)|DOTENV_CONFIG_PATH=(?=\s|$)|(?:unset|env -u)\s+DOTENV_CONFIG_PATH/;

const reason = REAL_ENV.test(command)
  ? "Pravi .env je zabranjen bez izričite dozvole vlasnika. Za testove koristi .env.test, a za spisak promenljivih .env.example."
  : PRODUCTION.test(command)
    ? "Ova komanda radi sa produkcionim podešavanjima (.env). Neka je pokrene vlasnik."
    : null;

if (reason) {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
}
