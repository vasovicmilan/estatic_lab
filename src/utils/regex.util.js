/**
 * Text a person typed into a search box, safe to use inside a Mongo $regex. Unescaped, "(" or "+381"
 * is an invalid pattern (the search ended in a 500), and a crafted pattern could stall the database.
 */
export function escapeRegex(value) {
  return String(value ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export default { escapeRegex };
