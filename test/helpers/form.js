// Reads an HTML form the way a browser would submit it: names and current values, with unchecked
// boxes, disabled fields and file inputs left out. Our own templates only, so no HTML parser is needed.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#34": '"', "#39": "'" };
const decode = (text = "") => text.replace(/&(amp|lt|gt|quot|#34|#39);/g, (_, name) => ENTITIES[name]);

function attributes(tag) {
  const found = {};
  for (const [, name, , a, b] of tag.replace(/^<\w+/, "").replace(/\/?>$/, "").matchAll(/([\w:.-]+)(\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
    found[name.toLowerCase()] = decode(a ?? b ?? "");
  }
  return found;
}

function fieldsOf(html) {
  const fields = [];
  const pattern = /<input\b(?:"[^"]*"|'[^']*'|[^>"'])*>|<textarea\b(?:"[^"]*"|[^>"])*>[\s\S]*?<\/textarea>|<select\b(?:"[^"]*"|[^>"])*>[\s\S]*?<\/select>/g;
  for (const [element] of html.matchAll(pattern)) {
    const opening = element.match(/^<\w+(?:"[^"]*"|'[^']*'|[^>"'])*>/)[0];
    const attrs = attributes(opening);
    if (!attrs.name || "disabled" in attrs) continue;
    if (element.startsWith("<textarea")) {
      fields.push([attrs.name, decode(element.slice(opening.length, -"</textarea>".length)).replace(/^\r?\n/, "")]);
    } else if (element.startsWith("<select")) {
      const options = [...element.matchAll(/<option\b(?:"[^"]*"|[^>"])*>/g)].map(([tag]) => attributes(tag));
      const chosen = options.filter((o) => "selected" in o);
      if ("multiple" in attrs) chosen.forEach((o) => fields.push([attrs.name, o.value]));
      else if (options.length) fields.push([attrs.name, (chosen.at(-1) || options[0]).value ?? ""]);
    } else if (["checkbox", "radio"].includes(attrs.type)) {
      if ("checked" in attrs) fields.push([attrs.name, attrs.value ?? "on"]);
    } else if (!["file", "submit", "button", "reset"].includes(attrs.type)) {
      fields.push([attrs.name, attrs.value ?? ""]);
    }
  }
  return fields;
}

/** Every form of the page: `{ action, method, enctype, fields: [[name, value], ...] }`. */
export function readForms(html) {
  return [...html.matchAll(/(<form\b(?:"[^"]*"|'[^']*'|[^>"'])*>)([\s\S]*?)<\/form>/g)].map(([, opening, inner]) => {
    const attrs = attributes(opening);
    return { attrs, action: attrs.action || "", method: (attrs.method || "GET").toUpperCase(), enctype: attrs.enctype || "application/x-www-form-urlencoded", fields: fieldsOf(inner) };
  });
}

/** Submits a form from readForms; `changes` replaces the values of the named fields. */
export function submitForm(agent, form, changes = {}) {
  const fields = [...form.fields.filter(([name]) => !(name in changes)), ...Object.entries(changes).flatMap(([name, value]) => [value].flat().map((v) => [name, v]))];
  const req = agent.post(form.action).redirects(0);
  if (form.enctype.startsWith("multipart")) {
    for (const [name, value] of fields) req.field(name, String(value));
    return req;
  }
  return req.type("form").send(new URLSearchParams(fields.map(([name, value]) => [name, String(value)])).toString());
}
