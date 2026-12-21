// Sajt treba da postoji na jednom hostu (beautymedica.rs). Search Console je pokazao da i "www" varijante
// URL-ova (blog tagovi, kategorije, kontakt) serviraju sadržaj, pa ih Google vodi kao duplikate
// ("Alternate page with proper canonical tag"). Svaki zahtev na www.<domen> dobija trajno preusmerenje (301) na
// isti put bez "www.", sa očuvanim query stringom. Isto se može uraditi i u Cloudflare-u (Redirect Rule);
// ovo je zaštita koja radi i kad pravilo tamo ne postoji.
export function stripWwwHost(hostname) {
  return typeof hostname === "string" && hostname.toLowerCase().startsWith("www.") ? hostname.slice(4) : null;
}

export function canonicalHostMiddleware(req, res, next) {
  const bareHost = stripWwwHost(req.hostname);
  if (!bareHost || (req.method !== "GET" && req.method !== "HEAD")) return next();
  // port ostaje samo ako je naveden (lokalni razvoj); u produkciji je https uvek
  const hostHeader = req.get("host") || "";
  const port = hostHeader.includes(":") ? `:${hostHeader.split(":").pop()}` : "";
  const protocol = process.env.NODE_ENV === "production" ? "https" : req.protocol;
  return res.redirect(301, `${protocol}://${bareHost}${port}${req.originalUrl}`);
}

export default canonicalHostMiddleware;
