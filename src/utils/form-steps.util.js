/**
 * Marks where each step of a long admin form begins. A step starts at the first field named
 * in `steps[i].first`; everything up to the next step's first field belongs to it. Without
 * JavaScript the same markers render as plain titled sections (see views/admin/_form.ejs),
 * with JavaScript public/js/admin-form-steps.js turns them into a stepper with progress bar.
 *
 *   applyFormSteps(fields, [{ title: "Osnovno" }, { title: "Sadržaj", first: "content" }, ...])
 *
 * The first step needs no `first` - it begins at the first field. Steps whose `first` field is
 * not in the form (e.g. a field only present on edit) are skipped, so one definition serves both
 * the create and the edit form. Returns { fields, stepped }.
 */
export function applyFormSteps(fields, steps) {
  if (!Array.isArray(fields) || !fields.length) return { fields, stepped: false };
  const marked = new Set();
  const out = fields.map((f) => ({ ...f }));

  steps.forEach((step, index) => {
    const target = index === 0 && !step.first ? out[0] : out.find((f) => f.name === step.first && !marked.has(f));
    if (target && !marked.has(target)) {
      target.sectionTitle = step.title;
      marked.add(target);
    }
  });

  return { fields: out, stepped: marked.size >= 2 };
}

export default { applyFormSteps };
