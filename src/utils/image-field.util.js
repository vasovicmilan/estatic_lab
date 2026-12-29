/**
 * Image of an admin form: a new upload replaces the stored one, otherwise only its description
 * can change. An empty description never erases the stored one.
 * @param {{ img: string, imgDesc?: string } | null | undefined} uploaded
 * @param {string | undefined} description
 * @param {{ img: string, imgDesc?: string } | null | undefined} existing
 */
export function resolveFormImage(uploaded, description, existing = null) {
  const imgDesc = String(description ?? "").trim();
  if (uploaded) return { img: uploaded.img, imgDesc: imgDesc || uploaded.imgDesc || "" };
  if (!existing?.img) return existing || null;
  return imgDesc ? { ...existing, imgDesc } : existing;
}

export default { resolveFormImage };
