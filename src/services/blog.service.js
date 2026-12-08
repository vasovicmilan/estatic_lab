import { isTagIndexable } from "../utils/tag-indexing.util.js";
import { BUSINESS } from "../config/business.config.js";
import postService from "./post.service.js";
import categoryService from "./category.service.js";
import tagService from "./tag.service.js";
import { buildPageSeo } from "../seo/index.js";
import siteContentService from "./site-content.service.js";
import { validationError } from "../utils/error.util.js";

export async function getBlogLandingData({ limit = 9, page = 1, search = "" } = {}) {
  const [posts, categoriesRaw, tags, totalCount] = await Promise.all([
    postService.findPublishedPosts({ limit, page, search }),
    categoryService.getPublicCategories("post"),
    tagService.getPublicTags("post"),
    postService.countAllPublishedPosts(),
  ]);
  const categories = await postService.attachPostCountsToCategories(categoriesRaw);

  const seo = await siteContentService.getStaticPageSeo("blog", { canonical: page > 1 ? `/blog?page=${page}` : "/blog" });

  return { ...posts, categories, tags, totalCount, seo };
}

export async function getBlogCategoryData(categorySlug, { limit = 9, page = 1 } = {}) {
  if (!categorySlug) validationError("categorySlug");

  const [category, categoriesRaw, tags, totalCount] = await Promise.all([
    categoryService.getCategoryBySlugAndDomain(categorySlug, "post"),
    categoryService.getPublicCategories("post"),
    tagService.getPublicTags("post"),
    postService.countAllPublishedPosts(),
  ]);
  const categories = await postService.attachPostCountsToCategories(categoriesRaw);
  const posts = await postService.findPublishedPosts({ limit, page, filters: { category: category._id } });

  const seo = buildPageSeo({
    title: `${category.name} | Blog | ${BUSINESS.name}`,
    description: category.shortDescription || `Pročitajte sve blog objave iz kategorije ${category.name}.`,
    canonical: page > 1 ? `/blog/kategorija/${category.slug}?page=${page}` : `/blog/kategorija/${category.slug}`,
    // Prazna kategorija (0 objava) nema šta da ponudi crawleru - noindex dok se ne
    // popuni, umesto da trajno visi kao thin-content stranica u indeksu.
    isIndexable: posts.total > 0,
  });

  return {
    ...posts,
    category: { id: category._id.toString(), naziv: category.name, slug: category.slug, description: category.shortDescription || "" },
    categories,
    tags,
    totalCount,
    seo,
  };
}

export async function getBlogTagData(tagSlug, { limit = 9, page = 1 } = {}) {
  if (!tagSlug) validationError("tagSlug");

  const [tag, categoriesRaw, tags, totalCount] = await Promise.all([
    tagService.getTagBySlugAndDomain(tagSlug, "post"),
    categoryService.getPublicCategories("post"),
    tagService.getPublicTags("post"),
    postService.countAllPublishedPosts(),
  ]);
  const categories = await postService.attachPostCountsToCategories(categoriesRaw);
  const posts = await postService.findPublishedPosts({ limit, page, filters: { tag: tag._id } });

  const seo = buildPageSeo({
    title: `#${tag.name} | Blog | ${BUSINESS.name}`,
    description: tag.description || `Blog objave označene sa ${tag.name}.`,
    canonical: page > 1 ? `/blog/tag/${tag.slug}?page=${page}` : `/blog/tag/${tag.slug}`,
    // Prazan ili tanak tag, kao i tag sa isključenim indeksiranjem, ne ide u pretragu.
    isIndexable: isTagIndexable(tag, posts.total),
  });

  return {
    ...posts,
    tag: { id: tag._id.toString(), naziv: tag.name, slug: tag.slug, description: tag.description || "" },
    categories,
    tags,
    totalCount,
    seo,
  };
}

export async function getBlogPostData(slug) {
  if (!slug) validationError("slug");

  const post = await postService.getPublicPostBySlug(slug);

  let relatedPosts = [];
  const firstCategoryId = post.kategorije?.[0]?.id;
  if (firstCategoryId) {
    const related = await postService.findPublishedPosts({ limit: 4, filters: { category: firstCategoryId } });
    relatedPosts = (related.data || []).filter((p) => p.id !== post.id).slice(0, 3);
  }

  return { post, relatedPosts };
}

export async function searchBlogPosts(search, { limit = 9, page = 1 } = {}) {
  if (!search) validationError("search");

  const [posts, categoriesRaw, tags, totalCount] = await Promise.all([
    postService.findPublishedPosts({ limit, page, search }),
    categoryService.getPublicCategories("post"),
    tagService.getPublicTags("post"),
    postService.countAllPublishedPosts(),
  ]);
  const categories = await postService.attachPostCountsToCategories(categoriesRaw);

  const seo = buildPageSeo({
    title: `Pretraga: ${search} | Blog | ${BUSINESS.name}`,
    description: `Rezultati pretrage za "${search}" na blogu ${BUSINESS.name}.`,
    canonical: `/blog/pretraga?q=${encodeURIComponent(search)}`,
    isIndexable: false,
  });

  return { ...posts, categories, tags, totalCount, search, seo };
}

export default {
  getBlogLandingData,
  getBlogCategoryData,
  getBlogTagData,
  getBlogPostData,
  searchBlogPosts,
};