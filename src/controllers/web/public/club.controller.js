import clubEventService from "../../../services/club-event.service.js";
import postService from "../../../services/post.service.js";
import { FEATURES } from "../../../config/features.config.js";
import { prepareClubPageData, prepareEventPageData } from "../../../presenters/public/club.presenter.js";
import { buildPageSeo } from "../../../seo/index.js";
import { buildBreadcrumbJsonLd, buildFaqPageJsonLd } from "../../../seo/utils.seo.js";
import siteContentService from "../../../services/site-content.service.js";
import { CLUB_PATH, CLUB_PUBLIC_NAME } from "../../../config/club.config.js";
import { BUSINESS } from "../../../config/business.config.js";
import { formatDateTime } from "../../../utils/date.time.util.js";
import { flashAndRedirect } from "../../../utils/flash.util.js";
import { logError } from "../../../utils/logger.util.js";

const crumbsJsonLd = (...rest) =>
  buildBreadcrumbJsonLd([{ name: "Početna", path: "/" }, { name: CLUB_PUBLIC_NAME, path: CLUB_PATH }, ...rest].map((c) => ({ name: c.name, url: `${BUSINESS.siteUrl}${c.path}` })));

const page = (res, view, { title, description, canonical, isIndexable = true, image, jsonLd }, data) => {
  const seo = buildPageSeo({ title: `${title} | ${BUSINESS.name}`, description, canonical, isIndexable, image });
  if (jsonLd) seo.jsonLd = jsonLd;
  return res.render(view, { pageTitle: seo.pageTitle, pageDescription: description, seo, data: { ...data, csrfToken: res.locals.csrfToken } });
};

export async function clubPage(req, res, next) {
  try {
    const [overview, content] = await Promise.all([clubEventService.getPublicOverview(), siteContentService.getClubPage()]);
    // a shared link shows a photo of the club (the first event that has one) instead of the site's generic picture
    const image = overview.events.find((event) => event.coverImage?.img)?.coverImage.img;
    const seo = await siteContentService.getStaticPageSeo("club", image ? { image } : {});
    // a problem with the blog must not take the club page down
    const posts = FEATURES.blog
      ? await postService.findPublishedByCategorySlugs(content.blogCategories).catch((error) => {
          logError("[clubPage] Objave iz bloga nisu učitane", error);
          return [];
        })
      : [];
    const data = { ...prepareClubPageData(overview, content), posts };
    seo.jsonLd = [buildFaqPageJsonLd(content.faq), crumbsJsonLd()].filter(Boolean);
    return res.render("club/index", { pageTitle: seo.pageTitle, pageDescription: seo.pageDescription, seo, data: { ...data, csrfToken: res.locals.csrfToken } });
  } catch (error) {
    logError("[clubPage] Greška", error);
    next(error);
  }
}

async function renderEvent(req, res, slug, { form = {}, errors = {} } = {}) {
  const userId = req.session?.user?.id || null;
  const found = await clubEventService.getPublicEvent(slug);
  const [access, mine] = await Promise.all([clubEventService.signUpAccess(found.event, userId), userId ? clubEventService.listMyRegistrations(userId) : []]);
  const data = prepareEventPageData(found, access, mine);
  const { lead } = await siteContentService.getClubPage();
  const { event } = found;
  res.status(Object.keys(errors).length ? 400 : 200);
  return page(
    res,
    "club/event",
    {
      title: `${event.name} - ${CLUB_PUBLIC_NAME}`,
      description: event.shortDescription || lead,
      canonical: `${CLUB_PATH}/dogadjaji/${event.slug}`,
      image: event.coverImage?.img,
      jsonLd: [crumbsJsonLd({ name: event.name, path: `${CLUB_PATH}/dogadjaji/${event.slug}` }), ...found.sessions.slice(0, 5).map((s) => ({
        "@context": "https://schema.org",
        "@type": "Event",
        name: event.name,
        startDate: s.startsAt.toISOString(),
        endDate: s.endsAt.toISOString(),
        description: event.shortDescription || undefined,
        location: { "@type": "Place", name: BUSINESS.name, address: BUSINESS.address?.streetAddress ? { "@type": "PostalAddress", ...BUSINESS.address } : undefined },
      }))],
    },
    { ...data, slug: event.slug, form, errors }
  );
}

export async function eventPage(req, res, next) {
  try {
    return await renderEvent(req, res, req.params.slug);
  } catch (error) {
    if (error.statusCode === 404) return next();
    logError("[clubEventPage] Greška", error, { slug: req.params.slug });
    next(error);
  }
}

export async function signUp(req, res, next) {
  let url = CLUB_PATH;
  try {
    if (req.validationErrors?.sessionId) return next();
    const session = await clubEventService.getSession(req.params.sessionId);
    url = `${CLUB_PATH}/dogadjaji/${session.event.slug}`;
    if (req.validationErrors) return await renderEvent(req, res, session.event.slug, { form: req.body, errors: req.validationErrors });
    const userId = req.session?.user?.id || null;
    await clubEventService.signUp(req.params.sessionId, req.body, userId);
    const message = userId ? `Prijavljeni ste za ${formatDateTime(session.startsAt)}.` : "Hvala! Poslali smo potvrdu na vašu email adresu.";
    return flashAndRedirect(req, res, "success", message, url);
  } catch (error) {
    logError("[clubSignUp] Greška", error, { sessionId: req.params.sessionId });
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, url);
    next(error);
  }
}

// a GET only shows the question: mail scanners open links, and that must not cancel anything
export async function cancelPage(req, res, next) {
  try {
    if (req.validationErrors) return next();
    const { session, open } = await clubEventService.getCancellation(req.params.token);
    return page(res, "club/cancel", { title: "Otkazivanje prijave", description: "Otkazivanje prijave", canonical: CLUB_PATH, isIndexable: false }, {
      token: req.params.token,
      open,
      name: session.event.name,
      when: formatDateTime(session.startsAt),
      path: CLUB_PATH,
      breadcrumbs: [],
    });
  } catch (error) {
    if (error.statusCode === 404) return next();
    logError("[clubCancelPage] Greška", error);
    next(error);
  }
}

export async function cancel(req, res, next) {
  try {
    if (req.validationErrors) return next();
    await clubEventService.cancelByToken(req.params.token);
    return flashAndRedirect(req, res, "success", "Prijava je otkazana.", CLUB_PATH);
  } catch (error) {
    logError("[clubCancel] Greška", error);
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, CLUB_PATH);
    next(error);
  }
}
