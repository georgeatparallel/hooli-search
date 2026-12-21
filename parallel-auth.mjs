// Only the opaque session ID goes to the browser. Pi never receives OAuth tokens.
import { keychain } from "./parallel-keychain.mjs";
import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const issuer = "https://platform.parallel.ai/getServiceKeys";
export const resource = "https://mcp.parallel.ai/mcp?login";
const random = () => randomBytes(32).toString("base64url");
const cookie = (req, name) => req.headers.cookie?.split(/;\s*/).find(c => c.startsWith(name + "="))?.slice(name.length + 1);
const maxAge = 30 * 24 * 60 * 60;

async function post(path, fields) {
  const register = path === "/register";
  const res = await fetch(issuer + path, {
    method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { Accept: "application/json", "Content-Type": register ? "application/json" : "application/x-www-form-urlencoded" },
    body: register ? JSON.stringify(fields) : new URLSearchParams(fields),
  });
  if (!res.ok) {
    const error = new Error("Parallel authorization failed. Please try signing in again.");
    if (res.status === 400 || res.status === 401) {
      const body = await res.json().catch(() => null);
      error.invalidGrant = body?.error === "invalid_grant";
    }
    throw error;
  }
  if (path !== "/token/revoke") return res.json();
}

async function register(origins, file) {
  if (file) {
    const id = await readFile(file, "utf8").catch(() => "");
    if (id.trim()) return id.trim();
  }
  const { client_id } = await post("/register", {
    client_name: "Hooli Search",
    redirect_uris: origins.map(origin => origin + "/auth/callback"),
  });
  if (!client_id) throw new Error("Parallel did not return a client ID.");
  if (file) await writeFile(file, client_id, { mode: 0o600 });
  return client_id;
}

export function parallelAuth(
  port, file = new URL("./.hooli-client-" + port, import.meta.url),
  store = process.platform === "darwin" ? keychain : null,
) {
  const origins = ["http://127.0.0.1:" + port, "http://localhost:" + port];
  const pending = new Map();
  const sessions = new Map();
  const sid = "hooli_session_" + port;
  const flow = "hooli_login_" + port;
  let registration;
  const originOf = req => origins.find(origin => origin === "http://" + req.headers.host && !req.socket.encrypted);
  const get = (map, key) => {
    const item = map.get(key);
    if (item && item.until > Date.now()) return item;
    map.delete(key);
  };
  const timer = setInterval(() => {
    for (const key of pending.keys()) get(pending, key);
    for (const account of sessions.values()) {
      if (account.until <= Date.now()) account.forget().catch(() => {});
    }
  }, 60000);
  timer.unref();

  const restoring = new Map();
  const setCookie = (name, value, age) =>
    name + "=" + value + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + age;
  const keyFor = (origin, id) => createHash("sha256").update(origin + "/" + id).digest("hex");

  // The provider's lifetime is a sliding window, reset only by a successful token exchange.
  function recordFor(clientId, tokens, previousOrg = "") {
    const age = Math.min(maxAge, tokens.refresh_token_expires_in ?? maxAge, tokens.authorization_expires_in ?? maxAge);
    if (!tokens.access_token || !tokens.refresh_token || !(tokens.expires_in > 0) || !(age > 0)) {
      throw new Error("Invalid token response from Parallel.");
    }
    return {
      clientId, refreshToken: tokens.refresh_token, until: Date.now() + age * 1000,
      organization: String(tokens.org_name || previousOrg).slice(0, 80),
    };
  }

  function activate(key, origin, record, tokens) {
    let access = tokens?.access_token;
    let expires = tokens ? Date.now() + tokens.expires_in * 1000 : 0;
    let refreshing;
    let closed = false;
    let unsaved = false;

    async function saveRotation() {
      if (!closed) await store?.write(key, record);
      unsaved = false;
    }

    async function renew() {
      // A failed Keychain write must never make us reuse the previous refresh token.
      if (unsaved) {
        await saveRotation();
        if (closed || expires > Date.now() + 60000) return;
      }
      let next;
      try {
        next = await post("/token", {
          grant_type: "refresh_token", client_id: record.clientId, refresh_token: record.refreshToken,
        });
      } catch (err) {
        if (!err.invalidGrant) throw new Error("Couldn’t refresh Parallel access. Please try again.");
        await current.forget();
        throw new Error("Parallel sign-in expired. Reload Hooli to sign in again.");
      }
      record = recordFor(record.clientId, next, record.organization);
      access = next.access_token;
      expires = Date.now() + next.expires_in * 1000;
      unsaved = true;
      await saveRotation();
    }

    function checkActive() {
      if (closed || record.until <= Date.now()) throw new Error("Signed out. Reload Hooli to continue.");
    }

    const current = {
      origin, cacheKey: random(),
      get until() { return record.until; },
      get organization() { return record.organization; },
      get active() { return !closed && record.until > Date.now(); },
      async accessToken() {
        checkActive();
        if (refreshing || unsaved || expires <= Date.now() + 60000) {
          // Concurrent searches must share one refresh, including the first one after restart.
          refreshing ??= renew().finally(() => { refreshing = null; });
          await refreshing;
        }
        checkActive();
        return access;
      },
      async forget() {
        closed = true;
        access = null;
        await store?.remove(key);
        sessions.delete(key);
      },
      async signOut() {
        closed = true;
        await refreshing?.catch(() => {});
        // Remove local access even if Parallel is temporarily unreachable.
        const [local, remote] = await Promise.allSettled([
          current.forget(),
          post("/token/revoke", { token: record.refreshToken }),
        ]);
        if (local.status === "rejected") return "logout-storage-error";
        return remote.status === "rejected" ? "revocation-error" : "signed-out";
      },
    };
    sessions.set(key, current);
    return current;
  }

  async function restore(key, origin) {
    const record = await store.read(key);
    if (!record) return null;
    if (!record.refreshToken || !record.clientId || !(record.until > Date.now())) {
      await store.remove(key);
      return null;
    }
    return activate(key, origin, record);
  }

  async function session(req, res) {
    const origin = originOf(req);
    const id = cookie(req, sid);
    if (!origin || !id || !/^[A-Za-z0-9_-]{43}$/.test(id)) return null;
    const key = keyFor(origin, id);
    let current = sessions.get(key);
    if (!current && store) {
      if (!restoring.has(key)) {
        restoring.set(key, restore(key, origin).finally(() => restoring.delete(key)));
      }
      current = await restoring.get(key);
    }
    if (current && !current.active) current = null;
    // A search can refresh the token after the HTML headers have already streamed.
    // Slide the browser cookie here, but always enforce the provider deadline above.
    if (res) res.setHeader("Set-Cookie", setCookie(sid, current ? id : "", current ? maxAge : 0));
    return current || null;
  }

  async function connect(origin, clientId, tokens) {
    const record = recordFor(clientId, tokens);
    const id = random();
    const key = keyFor(origin, id);
    try {
      await store?.write(key, record);
    } catch {
      await Promise.allSettled([
        store.remove(key),
        post("/token/revoke", { token: tokens.refresh_token }),
      ]);
      return null;
    }
    activate(key, origin, record, tokens);
    return id;
  }

  async function handle(req, res, url) {
    const origin = originOf(req);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const json = (status, value) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (!origin) return json(403, { error: "Open Hooli on the local loopback address to sign in." });

    if (url.pathname === "/auth/callback" && req.method === "GET") {
      const redirect = (fragment, id) => {
        const cookies = [setCookie(flow, "", 0)];
        if (id) cookies.push(setCookie(sid, id, maxAge));
        res.writeHead(303, { Location: "/#" + fragment, "Set-Cookie": cookies });
        res.end();
      };
      const key = cookie(req, flow);
      const attempt = get(pending, key);
      if (!attempt || attempt.origin !== origin || url.searchParams.get("state") !== attempt.state) {
        res.writeHead(303, { Location: "/#login-error" });
        return res.end();
      }
      pending.delete(key);
      const code = url.searchParams.get("code");
      if (!code || url.searchParams.has("error")) return redirect("login-canceled");
      try {
        const tokens = await post("/token", {
          grant_type: "authorization_code", client_id: attempt.clientId, code,
          redirect_uri: origin + "/auth/callback", code_verifier: attempt.verifier,
        });
        const id = await connect(origin, attempt.clientId, tokens);
        return id ? redirect("signed-in", id) : redirect("login-storage-error");
      } catch { return redirect("login-error"); }
    }

    if (req.method !== "POST" || req.headers.origin !== origin || req.headers["x-hooli-auth"] !== "1") {
      return json(403, { error: "Please sign in from Hooli." });
    }
    if (url.pathname === "/auth/logout") {
      pending.delete(cookie(req, flow));
      res.setHeader("Set-Cookie", [setCookie(sid, "", 0), setCookie(flow, "", 0)]);
      try {
        const account = await session(req);
        const result = account ? await account.signOut() : "signed-out";
        return json(200, { next: "/?logout=1#" + result });
      } catch { return json(200, { next: "/?logout=1#logout-storage-error" }); }
    }
    if (url.pathname !== "/auth/login") return json(404, { error: "Not found" });
    if (await session(req)) return json(409, { error: "Already signed in. Reload Hooli to continue." });
    try {
      registration ??= register(origins, file).catch(error => { registration = null; throw error; });
      const clientId = await registration;
      const key = random(), state = random(), verifier = random();
      const params = new URLSearchParams({
        client_id: clientId, redirect_uri: origin + "/auth/callback", response_type: "code",
        scope: "*", resource, state, code_challenge_method: "S256",
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      });
      pending.delete(cookie(req, flow));
      pending.set(key, { origin, clientId, state, verifier, until: Date.now() + 600000 });
      res.setHeader("Set-Cookie", setCookie(flow, key, 600));
      return json(200, { next: issuer + "/authorize?" + params });
    } catch { return json(502, { error: "Couldn’t start Parallel sign-in. Please try again." }); }
  }
  return { session, handle, supported: req => !!originOf(req) };
}
