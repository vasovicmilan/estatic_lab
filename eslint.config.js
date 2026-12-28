import js from "@eslint/js";
import globals from "globals";

// Pravila hvataju greške, ne stil pisanja. Pokretanje: npm run lint
const UNUSED = { args: "after-used", argsIgnorePattern: "^(_|req$|res$|next$)", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true };

const bugRules = {
  "no-unused-vars": ["error", UNUSED],
  "no-empty": ["error", { allowEmptyCatch: true }],
  "no-control-regex": "off", // kontrolni znakovi se namerno traže pri čišćenju linkova
  eqeqeq: ["error", "always", { null: "ignore" }],
  "no-var": "error",
  "prefer-const": ["error", { destructuring: "all" }],
  "array-callback-return": "error",
  "no-constructor-return": "error",
  "no-self-compare": "error",
  "no-template-curly-in-string": "error",
  "no-unreachable-loop": "error",
  "no-eval": "error",
  "no-implied-eval": "error",
  "no-new-func": "error",
  "no-throw-literal": "error",
};

const handWrittenCurrency = "Ne upisuj valutu ručno: koristi formatMoney() iz utils/price.util.js.";

export default [
  { ignores: ["**/*.min.js", "test-results/", "playwright-report/", "blob-report/", "coverage/", "logs/", "storage/"] },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs}"],
    languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: globals.node },
    rules: bugRules,
  },
  {
    // kod u pregledaču; stariji fajlovi namerno koriste var
    files: ["src/public/js/**/*.js"],
    languageOptions: { sourceType: "script", globals: { ...globals.browser, bootstrap: "readonly", Chart: "readonly" } },
    rules: { "no-var": "off" },
  },
  {
    // slojevi: kontroler ide preko servisa, a servis ne zna za HTTP slojeve
    files: ["src/controllers/**/*.js", "src/routes/**/*.js"],
    rules: { "no-restricted-imports": ["error", { patterns: [{ group: ["**/repositories/**"], message: "Upiti nad bazom idu kroz servis, ne direktno iz kontrolera ili rute." }] }] },
  },
  {
    files: ["src/services/**/*.js", "src/repositories/**/*.js", "src/models/**/*.js"],
    rules: { "no-restricted-imports": ["error", { patterns: [{ group: ["**/controllers/**", "**/routes/**"], message: "Servis, repozitorijum i model ne smeju da zavise od kontrolera i ruta." }] }] },
  },
  {
    files: ["src/{services,mappers,presenters,controllers,events}/**/*.js"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "TemplateElement[value.raw=/^ ?RSD\\b/]", message: handWrittenCurrency },
        { selector: "BinaryExpression[operator='+'] > Literal[value=/^ ?RSD\\b/]", message: handWrittenCurrency },
      ],
    },
  },
  {
    files: ["test/**/*.js"],
    rules: { "no-unused-vars": ["error", { ...UNUSED, args: "none" }] },
  },
  { files: ["test/e2e/**/*.js", "e2e-tutorials/**/*.{js,mjs}"], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  // scenariji za snimanje uputstava dele isti spisak uvoza
  { files: ["e2e-tutorials/**/*.{js,mjs}"], rules: { "no-unused-vars": "off" } },
  // k6 alat za opterećenje ima svoje globalne promenljive
  { files: ["test/load/**/*.js"], languageOptions: { globals: { __ENV: "readonly", __VU: "readonly", __ITER: "readonly" } } },
];
