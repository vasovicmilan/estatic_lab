import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import Category from "../../../src/models/category.model.js";
import Post from "../../../src/models/post.model.js";
import postService from "../../../src/services/post.service.js";

const query = (value) => {
  const q = new Proxy({}, { get: (_, key) => (key === "then" ? (ok, bad) => Promise.resolve(value).then(ok, bad) : () => q) });
  return q;
};

describe("blog posts on the club page", () => {
  afterEach(() => mock.restoreAll());

  it("asks for published posts from the found categories only", async () => {
    mock.method(Category, "findOne", ({ slug }) => query(slug === "nema" ? null : { _id: slug }));
    let asked = null;
    mock.method(Post, "find", (filter) => ((asked = filter), query([])));
    mock.method(Post, "countDocuments", () => query(0));
    assert.deepEqual(await postService.findPublishedByCategorySlugs(["a", "nema", "b"]), []);
    assert.deepEqual(asked.categories, { $in: ["a", "b"] });
    assert.equal(asked.status, "published");
  });

  it("shows nothing when no category exists", async () => {
    mock.method(Category, "findOne", () => query(null));
    assert.deepEqual(await postService.findPublishedByCategorySlugs(["nema"]), []);
  });
});
