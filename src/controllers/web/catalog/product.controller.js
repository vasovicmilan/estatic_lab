import { resolvePublicLimit } from "../../../utils/pagination.util.js";
import * as productService from "../../../services/product.service.js";
import * as categoryService from "../../../services/category.service.js";
import * as tagService from "../../../services/tag.service.js";
import * as testimonialService from "../../../services/testimonial.service.js";
import * as postService from "../../../services/post.service.js";
import {
  prepareProductListData,
  prepareProductCategoryData,
  prepareProductTagData,
  prepareProductDetailData,
} from "../../../presenters/catalog/product.presenter.js";
import siteContentService from "../../../services/site-content.service.js";
import { generateSeo } from "../../../seo/index.js";
import { buildItemListJsonLd } from "../../../seo/utils.seo.js";
import { renderContentBlocks } from "../../../utils/content-blocks.util.js";
import { logError } from "../../../utils/logger.util.js";

const BADGE_LABELS = {
  featured: "Istaknuti proizvodi",
  sale: "Proizvodi na akciji",
};

export async function productList(req, res, next) {
  try {
    const { page = 1, search = "", badge = "" } = req.query;
    const pageNum = parseInt(page, 10) || 1;
    const badgeFilter = ["featured", "sale"].includes(badge) ? badge : null;
    const isLandingView = pageNum === 1 && !search && !badgeFilter;

    const [result, categoriesRaw, tags, totalCount, latestPostsResult] = await Promise.all([
      productService.listPublicProducts({ page: pageNum, limit: resolvePublicLimit(req.query.limit, 12), search, filters: badgeFilter ? { badge: badgeFilter } : {} }),
      categoryService.getPublicCategories("product"),
      tagService.getPublicTags("product"),
      productService.countAllActiveProducts(),
      isLandingView ? postService.findPublishedPosts({ limit: 3 }) : null,
    ]);
    const categories = await productService.attachProductCountsToCategories(categoriesRaw);

    const shopIntro = await siteContentService.getShopIntro();
    const viewData = prepareProductListData(result, {
      shopIntro,
      query: req.query,
      categories,
      tags,
      totalCount,
      latestPosts: latestPostsResult?.data || [],
      isLandingView,
      badgeTitle: badgeFilter ? BADGE_LABELS[badgeFilter] : null,
    });
    const pageTitleBase = badgeFilter ? BADGE_LABELS[badgeFilter] : "Prodavnica";
    const pageSeo = await siteContentService.getPageSeoConfig("products");
    const seo = await generateSeo("page", { title: badgeFilter ? pageTitleBase : pageSeo.title, description: pageSeo.description, slug: pageSeo.path, noIndex: !!badgeFilter || pageSeo.noIndex }, req);
    const itemList = buildItemListJsonLd(req, result.data.map((p) => ({ name: p.naziv, path: `/prodavnica/${p.slug}` })));
    if (itemList) seo.jsonLd = [...(seo.jsonLd || []), itemList];

    return res.render("shop/products", {
      pageTitle: seo.title,
      pageDescription: seo.description,
      seo,
      data: viewData,
    });
  } catch (error) {
    logError("[productList] Greška pri učitavanju liste proizvoda", error, { page: req.query.page });
    next(error);
  }
}

export async function productCategory(req, res, next) {
  try {
    const { categorySlug } = req.params;
    const { page = 1 } = req.query;

    const [category, categoriesRaw, tags, totalCount] = await Promise.all([
      categoryService.getCategoryBySlugAndDomain(categorySlug, "product"),
      categoryService.getPublicCategories("product"),
      tagService.getPublicTags("product"),
      productService.countAllActiveProducts(),
    ]);
    const categories = await productService.attachProductCountsToCategories(categoriesRaw);
    const categoryIds = await categoryService.getCategoryAndDescendantIds(category._id, "product");
    const result = await productService.listPublicProducts({ page: parseInt(page, 10) || 1, limit: resolvePublicLimit(req.query.limit, 12), filters: { category: categoryIds } });

    const viewData = prepareProductCategoryData(
      {
        id: category._id.toString(),
        naziv: category.name,
        slug: category.slug,
        description: category.shortDescription || "",
        contentBlocks: renderContentBlocks(category.content),
      },
      result,
      req.query,
      { categories, tags, totalCount }
    );
    // Dopisano pre generateSeo da category.builder.js može da noindex-uje prazne kategorije.
    category.itemCount = result.total;
    const seo = await generateSeo("category", category, req);
    const itemList = buildItemListJsonLd(req, result.data.map((p) => ({ name: p.naziv, path: `/prodavnica/${p.slug}` })));
    if (itemList) seo.jsonLd = [...(seo.jsonLd || []), itemList];

    return res.render("shop/products", {
      pageTitle: seo.title,
      pageDescription: seo.description,
      seo,
      data: viewData,
    });
  } catch (error) {
    logError("[productCategory] Greška pri učitavanju kategorije proizvoda", error, { categorySlug: req.params.categorySlug });
    next(error);
  }
}

export async function productTag(req, res, next) {
  try {
    const { tagSlug } = req.params;
    const { page = 1 } = req.query;

    const [tag, categoriesRaw, tags, totalCount] = await Promise.all([
      tagService.getTagBySlugAndDomain(tagSlug, "product"),
      categoryService.getPublicCategories("product"),
      tagService.getPublicTags("product"),
      productService.countAllActiveProducts(),
    ]);
    const categories = await productService.attachProductCountsToCategories(categoriesRaw);
    const result = await productService.listPublicProducts({ page: parseInt(page, 10) || 1, limit: resolvePublicLimit(req.query.limit, 12), filters: { tag: tag._id } });

    const viewData = prepareProductTagData(
      { id: tag._id.toString(), naziv: tag.name, slug: tag.slug, description: tag.description || "" },
      result,
      req.query,
      { categories, tags, totalCount }
    );
    tag.itemCount = result.total;
    const seo = await generateSeo("tag", tag, req);
    const itemList = buildItemListJsonLd(req, result.data.map((p) => ({ name: p.naziv, path: `/prodavnica/${p.slug}` })));
    if (itemList) seo.jsonLd = [...(seo.jsonLd || []), itemList];

    return res.render("shop/products", {
      pageTitle: seo.title,
      pageDescription: seo.description,
      seo,
      data: viewData,
    });
  } catch (error) {
    logError("[productTag] Greška pri učitavanju taga proizvoda", error, { tagSlug: req.params.tagSlug });
    next(error);
  }
}

export async function productDetails(req, res, next) {
  try {
    const { slug } = req.params;

    const product = await productService.getPublicProductBySlug(slug);
    const testimonials = await testimonialService.getApprovedTestimonials({ product: product.id, limit: 10 });
    const ratingSummary = await testimonialService.getRatingSummary({ product: product.id });

    const recommendations = await productService.getProductRecommendations(product.id);

    const viewData = prepareProductDetailData(product, {
      relatedProducts: recommendations.similar,
      crossSellProducts: recommendations.crossSell,
      relatedServices: product.povezaneUsluge || [],
      testimonials,
    });
    product.recenzije = testimonials;
    product.ratingSummary = ratingSummary;
    const seo = await generateSeo("product", product, req);

    return res.render("shop/product-details", {
      pageTitle: seo.title,
      pageDescription: seo.description,
      seo,
      data: viewData,
    });
  } catch (error) {
    logError("[productDetails] Greška pri učitavanju detalja proizvoda", error, { slug: req.params.slug });
    next(error);
  }
}

export default { productList, productCategory, productTag, productDetails };