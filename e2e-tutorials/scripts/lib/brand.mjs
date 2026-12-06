import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// e2e-tutorials/brand.json - the brand of this installation (see the _comment inside it)
const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "brand.json");

export const BRAND = JSON.parse(fs.readFileSync(FILE, "utf8"));
export default BRAND;
