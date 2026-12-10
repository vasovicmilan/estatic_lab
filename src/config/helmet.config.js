import helmet from "helmet";

function isLocalHost(hostname) {
  if (!hostname) return true;
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname.startsWith("192.") ||
    hostname.startsWith("10.") ||
    hostname.startsWith("172.")
  );
}

function isHTTPS(req) {
  return req.secure || req.headers["x-forwarded-proto"] === "https";
}

// Inline skripte i inline rukovaoci događaja (onclick, onchange...) su uklonjeni iz šablona
// (vidi test/unit/views/no-inline-code.test.js), pa script-src više ne sadrži 'unsafe-inline'.
// CSP_ALLOW_INLINE_SCRIPTS=true je samo prekidač za brzi povratak bez novog deploy-a, ako se na
// produkciji pokaže da je negde ostao inline skript (u log pregledača piše koji je blokiran).
function allowInlineScripts() {
  return String(process.env.CSP_ALLOW_INLINE_SCRIPTS || "").toLowerCase() === "true";
}

// Isto važi za stilove: u šablonima i skriptama nema style="..." atributa ni <style> blokova (CSS dolazi iz
// fajlova, a skripte menjaju izgled preko element.style.x, što CSP ne blokira), pa style-src nema
// 'unsafe-inline'. CSP_ALLOW_INLINE_STYLES=true je isti prekidač za hitan povratak ako se na
// produkciji pokaže da je negde ostao inline stil (u konzoli pregledača piše koji je blokiran).
function allowInlineStyles() {
  return String(process.env.CSP_ALLOW_INLINE_STYLES || "").toLowerCase() === "true";
}

export function setupHelmet(app) {
  app.use(
    helmet({
      crossOriginOpenerPolicy: { policy: "same-origin" },
      crossOriginResourcePolicy: { policy: "same-site" },
      referrerPolicy: { policy: "no-referrer" },
      frameguard: { action: "sameorigin" },
      hidePoweredBy: true,
      noSniff: true,
    })
  );

  app.use((req, res, next) => {
    if (req.originalUrl.startsWith("/api")) return next();

    const https = isHTTPS(req);
    const local = isLocalHost(req.hostname);

    const csp = {
      "default-src": ["'self'"],
      "script-src": [
        "'self'",
        ...(allowInlineScripts() ? ["'unsafe-inline'"] : []),
        "https://cdn.jsdelivr.net",
        "https://accounts.google.com/gsi/client",
        "https://static.cloudflareinsights.com",
      ],
      "style-src": [
        "'self'",
        ...(allowInlineStyles() ? ["'unsafe-inline'"] : []),
        "https://cdn.jsdelivr.net",
        "https://fonts.googleapis.com",
      ],
      "font-src": ["'self'", "https://cdn.jsdelivr.net", "https://fonts.gstatic.com", "data:"],
      "img-src": ["'self'", "data:", "blob:", "https:"],
      "media-src": ["'self'", "blob:"],
      "connect-src": ["'self'", "https://accounts.google.com"],
      "base-uri": ["'self'"],
      // ★ ADD Google Maps domains to frame-src ★
      "frame-src": [
        "'self'",
        "https://accounts.google.com",
        "https://www.google.com",      // main Google Maps embed
        "https://maps.google.com",     // alternative
        "https://maps.gstatic.com",    // sometimes used for static resources
        "https://www.youtube-nocookie.com", // blog video block: embedded YouTube (see toVideoEmbedUrl)
        "https://player.vimeo.com",         // blog video block: embedded Vimeo
      ],
      "object-src": ["'none'"],
      "frame-ancestors": ["'self'"],
      "form-action": ["'self'"],
    };

    if (https && !local && process.env.NODE_ENV === "production") {
      csp["upgrade-insecure-requests"] = [];
    }

    const cspString = Object.entries(csp)
      .map(([key, values]) => (values.length === 0 ? "" : `${key} ${values.join(" ")};`))
      .filter(Boolean)
      .join(" ");

    res.setHeader("Content-Security-Policy", cspString);
    next();
  });

  app.use((req, res, next) => {
    const https = isHTTPS(req);
    const local = isLocalHost(req.hostname);

    if (!local && https && process.env.NODE_ENV === "production") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
    }
    next();
  });
}