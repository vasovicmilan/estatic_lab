// Order of the home page sections. What a shop sells decides what should come first, so the order
// depends on which modules are on (or on HOME_FOCUS=services|shop|content in .env to force one).
// A section whose module is off, or that has nothing to show, renders nothing - so these lists can
// safely name every section. Each name is a file in views/landing/sections/.
import FEATURES from "./features.config.js";

export const HOME_LAYOUTS = {
  // appointments and packages are the main offer (the original order)
  services: ["why-us", "about", "services", "testimonials", "packages", "products", "team", "blog", "closing-cta", "location"],
  // the shop is the main offer: products first, then reviews, then who we are
  shop: ["why-us", "products", "testimonials", "about", "services", "packages", "team", "closing-cta", "blog", "location"],
  // only a blog (or nothing to sell)
  content: ["why-us", "about", "blog", "testimonials", "team", "closing-cta", "location"],
};

export const HOME_FOCUS = (process.env.HOME_FOCUS || "auto").toLowerCase();

export function resolveHomeFocus(features = FEATURES, focus = HOME_FOCUS) {
  if (HOME_LAYOUTS[focus]) return focus;
  if (features.booking) return "services";
  if (features.shop) return "shop";
  return "content";
}

export function getHomeSections(features = FEATURES, focus = HOME_FOCUS) {
  return HOME_LAYOUTS[resolveHomeFocus(features, focus)];
}

export default { HOME_LAYOUTS, HOME_FOCUS, resolveHomeFocus, getHomeSections };
