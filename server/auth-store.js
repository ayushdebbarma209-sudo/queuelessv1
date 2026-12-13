const fs = require("node:fs");
const path = require("node:path");
const { rest } = require("./supabase-client");

const users = "queueless_users";
const sessions = "queueless_sessions";

const remote = {
  async findUser(field, value) {
    const column = field === "id" ? "id" : "phone";
    const rows = await rest(users, {
      query: `?${column}=eq.${encodeURIComponent(value)}&select=profile&limit=1`,
    });
    return rows[0]?.profile;
  },
  async saveUser(profile) {
    await rest(users, {
      method: "POST",
      query: "?on_conflict=id",
      prefer: "resolution=merge-duplicates",
      body: { id: profile.id, phone: profile.phoneNumber, profile },
    });
  },
  async createSession(sid, userId, expiresAt) {
    await rest(sessions, { method: "DELETE", query: `?expires_at=lt.${Date.now()}` });
    await rest(sessions, { method: "POST", body: { sid, user_id: userId, expires_at: expiresAt } });
  },
  async sessionUser(sid) {
    const rows = await rest(sessions, {
      query: `?sid=eq.${encodeURIComponent(sid)}&expires_at=gt.${Date.now()}&select=user_id`,
    });
    return rows[0]?.user_id;
  },
  async logout(sid) {
    await rest(sessions, { method: "DELETE", query: `?sid=eq.${encodeURIComponent(sid)}` });
  },
};

function local(directory) {
  function read(key) {
    const file = path.join(directory, key + ".json");
    if (!fs.existsSync(file)) return key === "users" ? [] : {};
    return JSON.parse(fs.readFileSync(file, "utf8"))[key];
  }

  function write(key, value) {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, key + ".json"), JSON.stringify({ [key]: value }, null, 2), { mode: 0o600 });
  }

  return {
    findUser(field, value) {
      return read("users").find(user => user[field] === value);
    },
    saveUser(user) {
      const records = read("users").filter(record => record.id !== user.id);
      write("users", [...records, user]);
    },
    createSession(sid, userId, expiresAt) {
      const records = read("sessions");
      for (const [key, session] of Object.entries(records)) {
        if (session.expiresAt <= Date.now()) delete records[key];
      }
      records[sid] = { userId, expiresAt };
      write("sessions", records);
    },
    sessionUser(sid) {
      const session = read("sessions")[sid];
      return session?.expiresAt > Date.now() ? session.userId : null;
    },
    logout(sid) {
      const records = read("sessions");
      delete records[sid];
      write("sessions", records);
    },
  };
}

module.exports = { local, remote };
