// Google Business Profile / Google Maps links hidden in the admin-editable sameAs list.
// Recognised: share.google, g.page, maps.app.goo.gl, goo.gl/maps, google.*/maps.
const GOOGLE_PROFILE_HOSTS = [/^share\.google$/i, /^g\.page$/i, /^maps\.app\.goo\.gl$/i, /^goo\.gl$/i];

export function isGoogleProfileUrl(url) {
  try {
    const u = new URL(String(url).trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (GOOGLE_PROFILE_HOSTS.some((re) => re.test(u.hostname))) return true;
    return /(^|\.)google\.[a-z.]+$/i.test(u.hostname) && u.pathname.startsWith("/maps");
  } catch {
    return false;
  }
}

export function findGoogleProfileUrl(sameAs = []) {
  return (Array.isArray(sameAs) ? sameAs : []).find(isGoogleProfileUrl) || null;
}
