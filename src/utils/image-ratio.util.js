import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_PATH = process.env.UPLOAD_PUBLIC_PATH || path.join(__dirname, "..", "public");
const cache = new Map();

// width/height from the first 30 bytes of a WebP file (every upload is saved as WebP)
export function readWebpSize(buffer) {
  if (!buffer || buffer.length < 30) return null;
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WEBP") return null;
  const chunk = buffer.toString("ascii", 12, 16);
  if (chunk === "VP8 ") {
    return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === "VP8L") {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X") {
    return { width: buffer.readUIntLE(24, 3) + 1, height: buffer.readUIntLE(27, 3) + 1 };
  }
  return null;
}

// CSS class (.mv-r-56 ... .mv-r-160, step 2) for the shape of an uploaded image, "" if unknown.
// Same limits as fit() in public/js/media-viewer.js. Upload names are unique, so results are cached.
export function mediaRatioClass(publicUrl) {
  if (typeof publicUrl !== "string" || !publicUrl.startsWith("/images/")) return "";
  if (cache.has(publicUrl)) return cache.get(publicUrl);

  const normalized = path.normalize(publicUrl);
  if (normalized.includes("..")) return "";

  let fd;
  try {
    fd = fs.openSync(path.join(PUBLIC_PATH, normalized), "r");
    const header = Buffer.alloc(30);
    fs.readSync(fd, header, 0, 30, 0);
    const size = readWebpSize(header);
    if (!size || !size.width || !size.height) return "";
    const ratio = Math.min(1.6, Math.max(0.5625, size.width / size.height));
    const className = `mv-r-${Math.round((ratio * 100) / 2) * 2}`;
    cache.set(publicUrl, className);
    return className;
  } catch {
    return "";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
