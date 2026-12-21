import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parallelAuth, resource } from "./parallel-auth.mjs";
import { searchParallel, searchParallelImages } from "./mcp.mjs";
import { renderImagesPage, renderHomePage } from "./render.mjs";

const host = "127.0.0.1:4789";
const origin = "http://" + host;
const request = (cookie, headers) => ({
  socket: {}, headers: { host, origin, "x-hooli-auth": "1", cookie, ...headers },
});

async function route(auth, path, cookie, headers) {
  const req = request(cookie, headers);
  req.method = path.startsWith("/auth/callback") ? "GET" : "POST";
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    writeHead(status, fields) { this.status = status; Object.assign(this.headers, fields); },
    end(body) { this.body = body && JSON.parse(body); },
  };
  await auth.handle(req, res, new URL(path, origin));
  return res;
}

test("login is local, same-origin, single-use and bound to the initiating browser", async t => {
  const auth = parallelAuth(4789, null, null);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, ...options });
    if (url.endsWith("/register")) return Response.json({ client_id: "test" });
    if (url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
    if (url.endsWith("/token")) {
      const refresh = options.body.get("grant_type") === "refresh_token";
      return Response.json({
        access_token: refresh ? "renewed" : "initial",
        refresh_token: refresh ? "rotated" : "first",
        expires_in: refresh ? 600 : 1,
        org_name: "Example <team>",
      });
    }
    return Response.json({ result: { content: [{ text: '{"results":[]}' }] } });
  });
  assert.equal((await route(auth, "/auth/login", "", { origin: "https://other.example" })).status, 403);
  assert.equal((await route(auth, "/auth/login", "", { host: "other.example" })).status, 403);
  assert.equal(calls.length, 0);
  const start = await route(auth, "/auth/login");
  const login = new URL(start.body.next);
  const params = login.searchParams;
  assert.equal(login.origin, "https://platform.parallel.ai");
  assert.equal(params.get("resource"), resource);
  assert.equal(params.get("redirect_uri"), origin + "/auth/callback");
  assert.equal(params.get("code_challenge_method"), "S256");
  const flow = start.headers["Set-Cookie"].split(";")[0];
  const callback = "/auth/callback?code=example&state=" + params.get("state");
  assert.equal((await route(auth, callback)).headers.Location, "/#login-error");
  assert.equal((await route(auth, callback + "bad", flow)).headers.Location, "/#login-error");
  assert.equal(calls.length, 1);

  const done = await route(auth, callback, flow);
  assert.equal(done.headers.Location, "/#signed-in");
  const verifier = calls[1].body.get("code_verifier");
  assert.equal(createHash("sha256").update(verifier).digest("base64url"), params.get("code_challenge"));
  assert.equal((await route(auth, callback, flow)).headers.Location, "/#login-error");
  const cookie = done.headers["Set-Cookie"][1];
  assert.match(cookie, /HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(cookie, /first|initial/);
  const sessionId = cookie.split(";")[0];
  const account = await auth.session(request(sessionId));
  assert.equal(await auth.session(request("")), null);
  assert.equal(await auth.session(request(sessionId, { host: "localhost:4789" })), null);
  assert.match(renderHomePage({ signedIn: true, organization: account.organization }), /Example &lt;team&gt;/);
  await Promise.all([searchParallelImages("sea otter", { account }), searchParallel("sea otter", { account })]);
  const refreshes = calls.filter(c => c.body instanceof URLSearchParams && c.body.get("grant_type") === "refresh_token");
  assert.equal(refreshes.length, 1);
  assert.equal(refreshes[0].body.get("refresh_token"), "first");
  const signed = calls.filter(c => c.url === resource);
  assert.equal(signed.length, 4);
  for (const call of signed) {
    assert.equal(call.headers.Authorization, "Bearer renewed");
    assert.equal(call.redirect, "error");
    assert.equal(call.credentials, "omit");
  }
  const images = signed.filter(c => c.headers["x-parallel-mcp-config"]);
  assert.equal(images.length, 2);
  assert.equal(JSON.parse(images[0].headers["x-parallel-mcp-config"]).image_search.override.advanced_settings.max_results, 20);
  await route(auth, "/auth/logout", sessionId);
  assert.equal(calls.at(-1).body.get("token"), "rotated");
  assert.equal(await auth.session(request(sessionId)), null);
  await assert.rejects(account.accessToken(), /Signed out/);
  await searchParallelImages("sea otter");
  for (const call of calls.slice(-2)) {
    assert.equal(call.url, "https://mcp.parallel.ai/mcp");
    assert.equal(call.headers.Authorization, undefined);
    assert.equal(call.headers["x-parallel-mcp-config"], undefined);
  }
});

test("only anonymous image searches automatically request a second batch", () => {
  const args = { query: "sea otter", data: { results: [], hasNext: true, page: 1 } };
  assert.match(renderImagesPage(args).body, /data-auto-load="true"/);
  assert.match(renderImagesPage({ ...args, signedIn: true }).body, /data-auto-load="false"/);
});

function fakeStore() {
  const entries = new Map();
  return {
    entries,
    async read(key) { return entries.get(key); },
    async write(key, record) { entries.set(key, { ...record }); },
    async remove(key) { entries.delete(key); },
  };
}

async function signIn(t, store, refresh, extra = {}) {
  const auth = parallelAuth(4789, null, store);
  const revocations = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/register")) return Response.json({ client_id: "client" });
    if (url.endsWith("/token/revoke")) {
      revocations.push(options.body.get("token"));
      return new Response(null, { status: 204 });
    }
    if (options.body.get("grant_type") === "refresh_token") {
      return refresh(options.body.get("refresh_token"));
    }
    return Response.json({
      access_token: "temporary", refresh_token: "saved", expires_in: 600, org_name: "Example", ...extra,
    });
  });
  const start = await route(auth, "/auth/login");
  const state = new URL(start.body.next).searchParams.get("state");
  const callback = await route(auth, "/auth/callback?code=code&state=" + state, start.headers["Set-Cookie"].split(";")[0]);
  const cookie = callback.headers["Set-Cookie"][1]?.split(";")[0];
  return { auth, cookie, callback, revocations };
}

test("restart restores the matching browser, rotates once and renews beyond the original 30 days", async t => {
  const store = fakeStore();
  const refreshed = [];
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { cookie, callback, revocations } = await signIn(t, store, token => {
    refreshed.push(token);
    return Response.json({ access_token: "new", refresh_token: "rotation-" + refreshed.length, expires_in: 600 });
  });
  assert.match(callback.headers["Set-Cookie"][1], /Max-Age=2592000/);
  const [key, record] = [...store.entries][0];
  assert.ok(!key.includes(cookie.split("=")[1]));
  assert.deepEqual(Object.keys(record).sort(), ["clientId", "organization", "refreshToken", "until"]);
  const day = 86400000;
  now += 25 * day;
  const restart = parallelAuth(4789, null, store);
  assert.equal(await restart.session(request(cookie, { host: "localhost:4789" })), null);
  assert.equal(await restart.session(request("")), null);
  const response = { setHeader(name, value) { this[name] = value; } };
  const [a, b] = await Promise.all([restart.session(request(cookie), response), restart.session(request(cookie))]);
  assert.equal(a, b);
  assert.match(response["Set-Cookie"], /Max-Age=2592000/);
  assert.equal(a.organization, "Example");
  assert.deepEqual(await Promise.all([a.accessToken(), b.accessToken()]), ["new", "new"]);
  assert.deepEqual(refreshed, ["saved"]);
  now += 10 * day;
  const again = parallelAuth(4789, null, store);
  const session = await again.session(request(cookie));
  assert.equal(await session.accessToken(), "new");
  assert.deepEqual(refreshed, ["saved", "rotation-1"]);
  await route(again, "/auth/logout", cookie);
  assert.deepEqual(revocations, ["rotation-2"]);
  assert.equal(store.entries.size, 0);
  assert.equal(await parallelAuth(4789, null, store).session(request(cookie)), null);
});

test("an expired grant is removed without any attempt to refresh", async t => {
  const store = fakeStore();
  const now = Date.now();
  const { cookie } = await signIn(t, store, null, { authorization_expires_in: 3600 });
  t.mock.method(Date, "now", () => now + 3601000);
  assert.equal(await parallelAuth(4789, null, store).session(request(cookie)), null);
  assert.equal(store.entries.size, 0);
});

test("temporary failures allow retry, invalid_grant clears the saved session", async t => {
  const store = fakeStore();
  let calls = 0;
  const { cookie } = await signIn(t, store, () => ++calls === 1
    ? new Response(null, { status: 503 })
    : Response.json({ error: "invalid_grant" }, { status: 400 }));
  const restarted = parallelAuth(4789, null, store);
  const account = await restarted.session(request(cookie));
  await assert.rejects(account.accessToken(), /try again/);
  assert.equal(store.entries.size, 1);
  await assert.rejects(account.accessToken(), /expired/);
  assert.equal(await restarted.session(request(cookie)), null);
  assert.equal(store.entries.size, 0);
});

test("signing out during refresh revokes the latest token and cannot recreate the session", async t => {
  const store = fakeStore();
  let complete;
  const { cookie, revocations } = await signIn(t, store, () => new Promise(resolve => { complete = resolve; }));
  const restarted = parallelAuth(4789, null, store);
  const account = await restarted.session(request(cookie));
  const pending = assert.rejects(account.accessToken(), /Signed out/);
  const logout = account.signOut();
  complete(Response.json({ access_token: "new", refresh_token: "latest", expires_in: 600 }));
  await Promise.all([pending, logout]);
  assert.deepEqual(revocations, ["latest"]);
  assert.equal(store.entries.size, 0);
});

test("unavailable storage on login revokes the grant and does not set a session cookie", async t => {
  const store = fakeStore();
  store.write = async () => { throw new Error("locked"); };
  const { cookie, callback, revocations } = await signIn(t, store);
  assert.equal(cookie, undefined);
  assert.equal(callback.headers.Location, "/#login-storage-error");
  assert.deepEqual(revocations, ["saved"]);
});

test("a failed Keychain update retries the write without replaying a used refresh token", async t => {
  const store = fakeStore();
  const tokens = [];
  const { cookie } = await signIn(t, store, token => {
    tokens.push(token);
    return Response.json({ access_token: "new", refresh_token: "rotated", expires_in: 600 });
  });
  const session = await parallelAuth(4789, null, store).session(request(cookie));
  const write = store.write;
  store.write = async () => { throw new Error("locked"); };
  await assert.rejects(session.accessToken(), /locked/);
  store.write = write;
  assert.equal(await session.accessToken(), "new");
  assert.deepEqual(tokens, ["saved"]);
  assert.equal([...store.entries.values()][0].refreshToken, "rotated");
});
