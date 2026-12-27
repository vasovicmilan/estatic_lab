import { buildPageSeo } from "../../../seo/index.js";

/** One view for every portal's analytics tab; `portal` picks the header and the tab bars. */
export function renderAnalytics(res, { portal, title, sections }) {
  return res.render("portal/analytics", {
    pageTitle: title,
    pageDescription: title,
    seo: buildPageSeo({ title, description: title, isIndexable: false }),
    data: { portal, title, sections },
  });
}
