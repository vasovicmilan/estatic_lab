import { describe, it } from "node:test";
import assert from "node:assert/strict";
import wheelRepo from "../../../src/repositories/wheel.repository.js";
import { getWheelForEdit, updateWheel } from "../../../src/services/wheel.service.js";

const wheel = (segments) => ({ _id: "507f1f77bcf86cd799439011", name: "Klub", slug: "klub", segments });

describe("wheel interest options", () => {
  it("a wheel with nothing picked offers the default three", async (t) => {
    t.mock.method(wheelRepo, "findWheelById", async () => wheel(undefined));
    const view = await getWheelForEdit(wheel()._id);
    assert.deepEqual(view.segmentOptions.map((o) => o.value), ["usluge", "kozmetika", "b2b"]);
  });

  it("saves only known options, also when a single one arrives as a string", async (t) => {
    t.mock.method(wheelRepo, "findWheelById", async () => wheel([]));
    let saved;
    t.mock.method(wheelRepo, "updateWheelById", async (id, data) => { saved = data; return { ...wheel(), ...data }; });
    await updateWheel(wheel()._id, { name: "Klub", segments: "dorucak" });
    assert.deepEqual(saved.segments, ["dorucak"]);
    await updateWheel(wheel()._id, { name: "Klub", segments: ["x", "kozmetika", "dorucak"] });
    assert.deepEqual(saved.segments, ["kozmetika", "dorucak"]);
  });
});
