// Express 5 leaves req.body undefined when a request has no body or an unsupported Content-Type
// (typical for bots POSTing to /kontakt or /registracija). Controllers and validators read
// req.body.<field>, so without this a body-less POST ended as a 500 instead of a 400 validation error.
export function ensureBodyObject(req, res, next) {
  if (req.body === undefined || req.body === null) req.body = {};
  next();
}

export default ensureBodyObject;
