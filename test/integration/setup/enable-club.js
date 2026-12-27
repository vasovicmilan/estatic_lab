// Mora biti prvi import u test fajlu: features.config čita ENABLED_MODULES samo jednom,
// a .env.test ne uključuje "club" modul. Svaki test fajl se izvršava u svom procesu.
const modules = (process.env.ENABLED_MODULES || "blog,shop,booking").split(",").map((m) => m.trim());
if (!modules.includes("club")) process.env.ENABLED_MODULES = [...modules, "club"].join(",");
