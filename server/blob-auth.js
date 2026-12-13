const crypto = require("node:crypto");

module.exports = function blobAuth(secret, blob = require("@vercel/blob")) {
  const key = Buffer.from(secret, "hex");
  const version = Symbol("etag");
  const digest = value => crypto.createHmac("sha256", key).update(value).digest("hex");
  const userId = phone => "usr_" + digest("phone:" + phone);
  const sessionPath = sid => "sessions/" + digest("sid:" + sid);

  async function read(path) {
    const result = await blob.get(path, { access: "private", useCache: false });
    if (!result) return undefined;
    const bytes = Buffer.from(await new Response(result.stream).arrayBuffer());
    const cipher = crypto.createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(path));
    cipher.setAuthTag(bytes.subarray(12, 28));
    const value = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString());
    value[version] = result.blob.etag;
    return value;
  }

  async function write(path, value, options) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(path));
    const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    const result = await blob.put(path, Buffer.concat([iv, cipher.getAuthTag(), data]), {
      access: "private", addRandomSuffix: false, ...options,
    });
    value[version] = result.etag;
  }

  return {
    findUser(field, value) {
      return read("users/" + (field === "id" ? value : userId(value)));
    },
    saveUser(user) {
      user.id = userId(user.phoneNumber);
      return write("users/" + user.id, user, user[version]
        ? { allowOverwrite: true, ifMatch: user[version] } : { allowOverwrite: false });
    },
    createSession(sid, userId, expiresAt) {
      return write(sessionPath(sid), { userId, expiresAt }, { ttlDays: 1 });
    },
    async sessionUser(sid) {
      const session = await read(sessionPath(sid));
      return session?.expiresAt > Date.now() ? session.userId : null;
    },
    logout(sid) {
      return blob.del(sessionPath(sid));
    },
  };
};
