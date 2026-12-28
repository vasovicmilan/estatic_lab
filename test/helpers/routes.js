// Lists every route the application really has. Express 5 does not keep the mount path of a nested
// router, so the prefixes are read from the "router.use(...)" lines of the mounting file and the
// routes themselves from the imported routers - a new route is picked up without touching the tests.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROUTES_DIR = path.join(process.cwd(), "src", "routes");

function ownRoutes(router, prefix) {
  return router.stack
    .filter((layer) => layer.route)
    .flatMap((layer) =>
      [layer.route.path].flat().flatMap((routePath) =>
        Object.keys(layer.route.methods).map((method) => ({ method, path: `${prefix}${routePath === "/" ? "" : routePath}` || "/" }))
      )
    );
}

export async function listRoutes(file, prefix) {
  const absolute = path.join(ROUTES_DIR, file);
  const source = fs.readFileSync(absolute, "utf8");
  const imports = new Map([...source.matchAll(/^import (\w+) from "(\.[^"]*\.routes\.js)"/gm)].map(([, name, rel]) => [name, rel]));
  const { default: router } = await import(pathToFileURL(absolute).href);

  const routes = ownRoutes(router, prefix).map((route) => ({ ...route, mount: "" }));
  for (const [, mount, rest] of source.matchAll(/^router\.use\("([^"]+)",\s*(.+)\);/gm)) {
    const name = rest.split(",").at(-1).trim();
    if (!imports.has(name)) continue;
    const { default: child } = await import(pathToFileURL(path.join(path.dirname(absolute), imports.get(name))).href);
    const mountPath = mount === "/" ? "" : mount;
    routes.push(...ownRoutes(child, `${prefix}${mountPath}`).map((route) => ({ ...route, mount: mountPath, permissioned: /requirePermission/.test(rest) })));
  }
  return routes;
}

/** Fills ":param" with the id given for it; a missing one is an error, so no route is skipped silently. */
export function fillPath(route, params) {
  return route.path.replace(/:(\w+)/g, (_, name) => {
    const value = typeof params[name] === "function" ? params[name](route) : params[name];
    if (value === undefined) throw new Error(`Nema vrednosti za :${name} (${route.path}) - dodaj je u test`);
    return String(value);
  });
}
