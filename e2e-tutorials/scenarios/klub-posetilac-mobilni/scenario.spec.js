import path from "path";
import { fileURLToPath } from "url";
import { test } from "../../scripts/tutorial.fixture.js";
import { connectDb, disconnectDb } from "../../../test/e2e/helpers/db.js";
import { run } from "../../flows/klub-posetilac.flow.js";

const SCENARIO_ID = path.basename(path.dirname(fileURLToPath(import.meta.url)));
const MOBILE = true;

test.describe("Tutorial: klub za posetioca (telefon)", () => {
  test.use({ tutorialDevice: MOBILE ? "mobile" : "desktop", tutorialActor: "Posetilac" });

  test.beforeAll(connectDb);
  test.afterAll(disconnectDb);

  test("posetilac se prijavljuje na doručak i otkazuje prijavu", async ({ page, browser, tut }) => {
    test.slow();
    await run({ page, browser, tut, mobile: MOBILE, scenarioId: SCENARIO_ID });
  });
});
