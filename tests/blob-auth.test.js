const test = require("node:test");
const assert = require("node:assert/strict");
const createStore = require("../server/blob-auth");

test("private auth records are encrypted, versioned and revocable", async () => {
  const files = new Map();
  const store = createStore("ab".repeat(32), {
    async get(path, options) {
      assert.equal(options.useCache, false);
      const file = files.get(path);
      return file && { stream: file.bytes, blob: file };
    },
    async put(path, bytes, options) {
      assert.equal(options.access, "private");
      assert.equal(options.ifMatch, files.get(path)?.etag);
      const file = { bytes, etag: String(Number(options.ifMatch || 0) + 1) };
      files.set(path, file);
      return file;
    },
    async del(path) { files.delete(path); },
  });
  const user = { phoneNumber: "0000000000", firstName: "Sample" };
  await store.saveUser(user);
  const saved = await store.findUser("phoneNumber", user.phoneNumber);
  saved.firstName = "Updated";
  await store.saveUser(saved);
  assert.equal((await store.findUser("id", user.id)).firstName, "Updated");
  await assert.rejects(store.saveUser(user));
  await store.createSession("sample-session", user.id, Date.now() + 60000);
  assert.equal(await store.sessionUser("sample-session"), user.id);
  for (const [path, file] of files) {
    assert.doesNotMatch(path + file.bytes.toString(), /0000000000|Updated|sample-session/);
  }
  await store.logout("sample-session");
  assert.equal(await store.sessionUser("sample-session"), null);
  await store.createSession("expired", user.id, 1);
  assert.equal(await store.sessionUser("expired"), null);
});
