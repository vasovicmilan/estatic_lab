// A signed-in person for HTTP tests: a browser session with its CSRF token, plus an API token on demand.
import request from "supertest";
import { registerAndLogin, ensureRole } from "./session.js";
import { getCsrfToken } from "./csrf.js";

export async function signIn(app, roleName, { email = `${roleName}@example.com`, ...options } = {}) {
  await ensureRole("user");
  const agent = request.agent(app);
  const user = await registerAndLogin(agent, { email, roleName, ...options });
  const { token } = await getCsrfToken(agent, "/prijava");

  const send = (method, path, body = {}) => agent[method](path).set("X-CSRF-Token", token).send(body).redirects(0);

  return {
    agent,
    user,
    get: (path) => agent.get(path).redirects(0),
    post: (path, body) => send("post", path, body),
    put: (path, body) => send("put", path, body),
    delete: (path, body) => send("delete", path, body),
    async api() {
      const res = await request(app).post("/api/v1/auth/login").send({ email, password: "Lozinka1234" });
      const bearer = `Bearer ${res.body.data.token}`;
      const call = (method) => (path, body) => {
        const req = request(app)[method](`/api/v1${path}`).set("Authorization", bearer);
        return body === undefined ? req : req.send(body);
      };
      return { get: call("get"), post: call("post"), put: call("put"), delete: call("delete") };
    },
  };
}

/** Event listeners run after the response has been sent, so their result has to be waited for. */
export async function waitFor(check, what, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Nije se desilo na vreme: ${what}`);
}
