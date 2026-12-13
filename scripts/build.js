const fs = require("node:fs");
const path = require("node:path");

const output = path.resolve(__dirname, "../dist");
fs.rmSync(output, { recursive: true, force: true });
fs.cpSync("web", output, { recursive: true });
fs.cpSync("health-claims/dist/client", path.join(output, "health-claims"), { recursive: true });
