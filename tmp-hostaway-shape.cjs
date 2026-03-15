const fs = require("fs");
const path = require("path");
(async () => {
  const keytar = require("keytar");
  const settingsPath = path.join(process.env.APPDATA, "@str-ops", "desktop", "settings.json");
  const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  const account = (settings.hostawayAccounts || []).find((a) => a && a.active);
  if (!account) { console.log("NO_ACTIVE_ACCOUNT"); return; }
  const secretKey = `hostaway_token_${account.id}`;
  const token = await keytar.getPassword("str-ops-desktop", secretKey);
  if (!token) { console.log("NO_TOKEN_IN_KEYTAR"); return; }
  const base = String(account.apiBaseUrl || "").replace(/\/$/, "");
  const endpoints = ["/v1/messages?limit=5&offset=0", "/v1/conversations?limit=5&offset=0", "/v1/reservations?limit=5&offset=0"];
  for (const ep of endpoints) {
    const url = `${base}${ep}`;
    console.log(`--- ${ep}`);
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
      console.log(`status=${res.status}`);
      const body = await res.json();
      const result = body?.result;
      if (Array.isArray(result)) {
        console.log(`items=${result.length}`);
        if (result.length > 0) {
          const first = result[0];
          console.log(`first_keys=${Object.keys(first).join(",")}`);
          console.log(JSON.stringify(first, null, 2));
        }
      } else if (result && typeof result === "object") {
        console.log("items=object");
        console.log(`result_keys=${Object.keys(result).join(",")}`);
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log("items=0");
      }
    } catch (error) {
      console.log(`ERROR=${error && error.message ? error.message : String(error)}`);
    }
  }
})();
