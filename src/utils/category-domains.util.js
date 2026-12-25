import { CATEGORY_DOMAINS } from "../models/category.model.js";
import { FEATURES } from "../config/features.config.js";

// The schema knows every domain (so stored data stays valid when a module is switched off), while
// forms, validators and services offer only the domains of the modules that are on.
const MODULE_DOMAINS = { club: "klub" };

export const ENABLED_CATEGORY_DOMAINS = CATEGORY_DOMAINS.filter((domain) => !MODULE_DOMAINS[domain] || FEATURES[MODULE_DOMAINS[domain]]);
