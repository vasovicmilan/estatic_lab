// Arhiva taga sa samo jednom stavkom je tanka, skoro duplirana strana: ostaje dostupna
// posetiocima, ali se ne indeksira i ne ide u sitemap.
export const MIN_ITEMS_FOR_INDEXED_TAG = 2;

export function isTagIndexable(tag, itemCount) {
  return tag?.isActive !== false && tag?.isIndexable !== false && itemCount >= MIN_ITEMS_FOR_INDEXED_TAG;
}
