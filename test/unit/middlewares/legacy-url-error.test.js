import { describe, it } from "node:test";
import assert from "node:assert/strict";
import redirectService from "../../../src/services/redirect.service.js";
import { legacyUrlErrorMiddleware } from "../../../src/middlewares/legacy-url.middleware.js";
import { AppError } from "../../../src/utils/error.util.js";

const notFound = () => new AppError("nema", 404);
const request = (path, method = "GET") => ({ method, path, originalUrl: path, get: () => "", headers: {} });

function run(error, req) {
  return new Promise((resolve) => {
    const res = { redirect: (status, target) => resolve({ status, target }) };
    legacyUrlErrorMiddleware(error, req, res, (err) => resolve({ err }));
  });
}

describe("legacyUrlErrorMiddleware", () => {
  it("301s a route-level 404 that has a redirect entry", async (t) => {
    t.mock.method(redirectService, "resolveRedirect", async () => ({ type: "redirect", target: "/paketi/novi" }));
    assert.deepEqual(await run(notFound(), request("/paketi/stari")), { status: 301, target: "/paketi/novi" });
  });

  it("answers 410 for a 'gone' entry", async (t) => {
    t.mock.method(redirectService, "resolveRedirect", async () => ({ type: "gone" }));
    const result = await run(notFound(), request("/blog/tag/stari"));
    assert.equal(result.err.statusCode, 410);
  });

  it("keeps the original 404 when there is no entry", async (t) => {
    t.mock.method(redirectService, "resolveRedirect", async () => null);
    const error = notFound();
    assert.equal((await run(error, request("/nesto"))).err, error);
  });

  it("does not touch other errors or POST requests", async (t) => {
    const lookup = t.mock.method(redirectService, "resolveRedirect", async () => ({ type: "gone" }));
    const server = new AppError("kvar", 500);
    assert.equal((await run(server, request("/paketi/x"))).err, server);
    const post = notFound();
    assert.equal((await run(post, request("/paketi/x", "POST"))).err, post);
    assert.equal(lookup.mock.callCount(), 0);
  });
});
