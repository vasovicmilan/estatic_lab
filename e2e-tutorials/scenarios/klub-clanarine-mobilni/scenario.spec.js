import path from "path";
import { fileURLToPath } from "url";
import { test } from "../../scripts/tutorial.fixture.js";
import { connectDb, disconnectDb } from "../../../test/e2e/helpers/db.js";
import { run } from "../../flows/klub-clanarine.flow.js";

const SCENARIO_ID = path.basename(path.dirname(fileURLToPath(import.meta.url)));
const MOBILE = true;

test.describe("Tutorial: klub - članarine (telefon)", () => {
  test.use({ tutorialDevice: MOBILE ? "mobile" : "desktop", tutorialActor: "Administrator" });

  test.beforeAll(connectDb);
  test.afterAll(disconnectDb);

  test("admin pravi plan i karticu i evidentira dolazak", async ({ page, browser, tut }) => {
    test.slow();
    await run({ page, browser, tut, mobile: MOBILE, scenarioId: SCENARIO_ID });
  });
});
