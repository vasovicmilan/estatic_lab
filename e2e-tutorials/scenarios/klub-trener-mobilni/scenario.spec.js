import path from "path";
import { fileURLToPath } from "url";
import { test } from "../../scripts/tutorial.fixture.js";
import { connectDb, disconnectDb } from "../../../test/e2e/helpers/db.js";
import { run } from "../../flows/klub-trener.flow.js";

const SCENARIO_ID = path.basename(path.dirname(fileURLToPath(import.meta.url)));
const MOBILE = true;

test.describe("Tutorial: trener kluba (telefon)", () => {
  test.use({ tutorialDevice: MOBILE ? "mobile" : "desktop", tutorialActor: "Trener" });

  test.beforeAll(connectDb);
  test.afterAll(disconnectDb);

  test("trener otvara karticu, dodaje termine i beleži dolaske", async ({ page, browser, tut }) => {
    test.slow();
    await run({ page, browser, tut, mobile: MOBILE, scenarioId: SCENARIO_ID });
  });
});
