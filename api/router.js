process.env.QUEUELESS_HOSTED = "1";
const { dispatchApi } = require("../server");

module.exports = (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const route = url.pathname === "/api/router"
    ? "/api/" + (req.query?.route || url.searchParams.get("route") || "")
    : url.pathname;
  return dispatchApi(req, res, route);
};
