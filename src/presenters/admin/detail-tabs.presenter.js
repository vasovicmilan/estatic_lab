/**
 * Splits the cards of a details page into the ones that are always visible (`top`: status, money)
 * and tabs. A card names its tab in `tab`; a tab without cards is left out.
 */
export function buildDetailTabs(cards, tabs) {
  const known = new Set(tabs.map((tab) => tab.id));
  const lost = cards.find((card) => card.tab && !known.has(card.tab));
  if (lost) throw new Error(`Kartica "${lost.title}" traži nepostojeći tab: ${lost.tab}`);

  return {
    top: cards.filter((card) => !card.tab),
    tabs: tabs.map((tab) => ({ ...tab, cards: cards.filter((card) => card.tab === tab.id) })).filter((tab) => tab.cards.length > 0),
  };
}

export default { buildDetailTabs };
