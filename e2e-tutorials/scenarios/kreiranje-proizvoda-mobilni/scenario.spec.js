import path from "path";
import { fileURLToPath } from "url";
import { test, expect, typeSlowly } from "../../scripts/tutorial.fixture.js";
import { connectDb, disconnectDb } from "../../../test/e2e/helpers/db.js";
import { loginViaUISlowly, seedAdminUser, enterAdminPanel, navigateAdminViaMenu, clickAdminCreateButton, clickVisibly, revealFormStepOf } from "../../scripts/slow-actions.js";
import { expectFlashSuccess } from "../../../test/e2e/helpers/e2e-helpers.js";
import Product from "../../../src/models/product.model.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_IMAGE = path.resolve(__dirname, "../../fixtures/images/proizvod-serum.jpg");

/**
 * Tutorial scenario, not a regression test - the most involved admin flow in
 * this whole tutorial set, and deliberately shown as such: product creation is
 * a real 3-phase wizard (product.presenter.js's prepareProductCreateStep1Data /
 * prepareProductDetailsMediaStepData / prepareProductSeoPublishStepData), each
 * phase its own full page load and POST - not a single long form. Combines
 * everything the other admin-creation tutorials introduced separately: a
 * product-kind chooser with its variation editor, a required image upload (kreiranje-paketa,
 * kreiranje-blog-posta), and the block-based content editor
 * (kreiranje-blog-posta) - all on ONE entity, across 3 separate page loads.
 * Only the fields that actually matter for a working, published product are
 * filled - many optional fields (gallery, video, similar products, FAQ,
 * long description) are left alone, same "don't exhaustively fill every field"
 * choice every other admin-creation tutorial in this set makes.
 */
const MOBILE = true;

test.describe("Tutorial: kreiranje proizvoda (telefon)", () => {
  test.use({ tutorialDevice: "mobile", tutorialActor: "Administrator" });

  test.beforeAll(async () => {
    await connectDb();
  });

  test.afterAll(async () => {
    await disconnectDb();
  });

  test("admin kreira i objavljuje novi proizvod kroz sve tri faze", async ({ page, tut }) => {
    test.slow();

    const adminEmail = `tutorial-product-create-admin-${Date.now()}@example.com`;
    await seedAdminUser({ email: adminEmail, firstName: "Admin", lastName: "Nalog" });

    const suffix = Date.now();
    const productName = `Serum za lice sa vitaminom C ${suffix}`;
    const productSku = `SRM-VITC-${suffix}`;

    // jedan već postojeći dodatak, da bi u fazi 3 imalo šta da se izabere kao "Uz ovo ide"
    const addon = await Product.create({
      name: `Četkica za nanošenje seruma ${suffix}`,
      slug: `cetkica-za-serum-${suffix}`,
      sku: `CTK-${suffix}`,
      shortDescription: "Mekana četkica za ravnomerno nanošenje.",
      isActive: true,
      image: { img: "/images/demo/proizvod-cetkica-medium.webp", imgDesc: "Četkica za nanošenje seruma" },
      variations: [{ label: "Standard", price: 600, stock: 20, isActive: true }],
    });

    await tut.step("admin-prijava", async () => {
      await loginViaUISlowly(page, { email: adminEmail });
    });

    await enterAdminPanel(page, tut, undefined, { stepIdPrefix: "admin-ulazak", mobile: MOBILE });
    await navigateAdminViaMenu(page, tut, undefined, { groupLabel: "Prodavnica", itemLabel: "Proizvodi", stepIdPrefix: "admin-proizvodi", mobile: MOBILE });
    await clickAdminCreateButton(page, tut, undefined, { createLabel: "Novi proizvod", stepIdPrefix: "admin-proizvodi" });

    // --- faza 1: osnovni podaci ---
    await tut.step("faza1-naziv-i-sku", async () => {
      await typeSlowly(page.locator('input[name="name"]'), productName);
      await typeSlowly(page.locator('input[name="sku"]'), productSku);
    });

    // vrsta artikla određuje koja polja nudi uređivač varijanti u sledećoj fazi
    await tut.step("faza1-vrsta-artikla", async () => {
      const kind = page.locator("label.ve-kind", { hasText: "Varijante po nazivu" });
      await clickVisibly(kind, { mobile: true });
      await expect(kind.locator('input[name="productKind"]')).toBeChecked();
    });

    await tut.step("faza1-nastavak", async () => {
      await page.locator("[data-submit-btn]").click();
      // faza 2 stiže na sopstvenu URL adresu, sa "current: 2, total: 3" u
      // indikatoru napretka
      await expect(page.getByText("Faza 2 od 3")).toBeVisible();
    });

    // --- faza 2: varijante, medija ---
    await tut.step("faza2-kratak-opis", async () => {
      await typeSlowly(page.locator('textarea[name="shortDescription"]'), "Lagana formula sa vitaminom C za ujednačen ten i prirodan sjaj.");
    });

    await tut.step("faza2-dodavanje-varijante", async () => {
      const editor = page.locator("[data-variation-editor]");
      await editor.locator("[data-ve-add]").click();
      const row = editor.locator("[data-ve-row]").last();
      await typeSlowly(row.locator('input[placeholder="npr. 250 ml"]'), "30 ml");
      await typeSlowly(row.locator("[data-ve-price]"), "2900");
      // novi red već ima 0 u polju za zalihe - prvo ga praznimo
      await row.locator("[data-ve-stock]").fill("");
      await typeSlowly(row.locator("[data-ve-stock]"), "25");
    });

    await tut.step("faza2-otpremanje-slike", async () => {
      await page.locator('input[name="productImage"]').setInputFiles(DEMO_IMAGE);
      await typeSlowly(page.locator('input[name="imageDesc"]'), "Serum za lice sa vitaminom C - bočica 30ml");
    });

    await tut.step("faza2-nastavak", async () => {
      await page.locator("[data-submit-btn]").click();
      await expect(page.getByText("Faza 3 od 3")).toBeVisible();
    });

    // --- faza 3: preporuke, dostava, objava ---
    await tut.step("faza3-uz-ovo-ide", async () => {
      const picker = page.locator('[data-multiselect-name="crossSellProducts"]');
      await revealFormStepOf(picker);
      await picker.locator("[data-multiselect-source]").selectOption(addon._id.toString());
      await picker.locator("[data-multiselect-add]").click();
      await expect(picker.locator("[data-multiselect-chip]")).toHaveCount(1);
    });

    await tut.step("faza3-nacin-dostave", async () => {
      // eksplicitno biramo "standard" (isto što i podrazumevano) samo da bi se
      // ovo polje uopšte prikazalo u tutorijalu - stvarno bitno postaje tek za
      // velike/teške artikle (videti scenario "dostava-velikog-artikla")
      const shipping = page.locator('select[name="shippingClass"]');
      await revealFormStepOf(shipping);
      await shipping.selectOption("standard");
    });

    await tut.step("faza3-objavljivanje", async () => {
      // "Objavi proizvod odmah" je već čekirano po podrazumevanoj vrednosti -
      // ne dira se, samo se čuva
      const submit = page.locator("[data-submit-btn]");
      await revealFormStepOf(submit);
      await submit.click();
      await expectFlashSuccess(page);
    });

    const product = await Product.findOne({ sku: productSku });
    expect(product).toBeTruthy();
    expect(product.name).toBe(productName);
    expect(product.isActive).toBe(true);
    expect(product.variations).toHaveLength(1);
    expect(product.variations[0].label).toBe("30 ml");
    expect(product.productKind).toBe("named");
    expect(product.crossSellProducts.map(String)).toEqual([addon._id.toString()]);
    expect(product.variations[0].price).toBe(2900);
    expect(product.variations[0].stock).toBe(25);
    expect(product.image?.img).toBeTruthy();
  });
});
