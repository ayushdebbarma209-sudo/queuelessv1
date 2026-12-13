const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
process.env.SYNC_HEALTH = "false";
const handler = require("../api/router");

async function request(url, body, cookie) {
  const headers = {};
  const res = {
    setHeader(key, value) { headers[key] = value; },
    writeHead(status, values) { this.status = status; Object.assign(headers, values); },
    end(text) { this.data = JSON.parse(text); },
  };
  await handler({ url, method: body ? "POST" : "GET", body, headers: { cookie } }, res);
  return { ...res, headers };
}

test("Vercel route, parsed bodies and hosted restrictions", async () => {
  assert.equal((await request("/api/router?route=health")).data.authReady, true);
  assert.equal((await request("/api/auth/session")).data.authenticated, false);
  assert.equal((await request("/api/setup/phone-email", {})).status, 403);
  assert.equal((await request("/api/auth/register", {})).status, 400);
  assert.equal((await request("/api/vault")).status, 401);
  assert.equal((await request("/api/claims", { insurerCode: "TEST", policyNo: "DEMO", amount: 1 })).status, 202);
});

test("MPIN login, session lookup and logout via simulated Supabase REST", async t => {
  const profile = {
    id: "usr_test", phoneNumber: "1234567890", firstName: "Demo",
    mpinHash: "salt:" + crypto.scryptSync("1234", "salt", 32).toString("hex"),
  };
  let session;
  t.mock.method(global, "fetch", async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith("/queueless_users")) return Response.json([{ profile }]);
    assert.ok(pathname.endsWith("/queueless_sessions"));
    if (init.method === "POST") session = JSON.parse(init.body);
    if (init.method === "DELETE" && searchParams.has("sid")) session = null;
    return Response.json(session ? [session] : []);
  });
  const login = await request("/api/auth/login-mpin", { phoneNumber: profile.phoneNumber, mpin: "1234" });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  assert.ok(!login.data.user.mpinHash);
  const cookie = login.headers["Set-Cookie"];
  assert.match(cookie, /Secure/);
  assert.equal((await request("/api/auth/session", null, cookie)).data.authenticated, true);
  await request("/api/auth/logout", {}, cookie);
  assert.equal((await request("/api/auth/session", null, cookie)).data.authenticated, false);
});

test("local accounts and sessions survive reopening", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "queueless-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const { local } = require("../server/auth-store");
  local(dir).saveUser({ id: "demo", phoneNumber: "1234567890" });
  local(dir).createSession("sid", "demo", Date.now() + 60000);
  assert.equal(local(dir).findUser("id", local(dir).sessionUser("sid")).phoneNumber, "1234567890");
  local(dir).logout("sid");
  assert.equal(local(dir).sessionUser("sid"), null);
});
