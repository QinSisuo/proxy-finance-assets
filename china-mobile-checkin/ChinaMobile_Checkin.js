// Loon dual-account candidate, based on Curtinp118 cmcc.js.
(function () {
  "use strict";
  const VERSION = "2.1.0-beta.6";
  const HOST = "wx.10086.cn";
  const BASE = "https://" + HOST + "/qwhdhub/api/mark/mark31";
  const REFERER = "https://wx.10086.cn/qwhdhub/qwhdmark/1021122301?channelId=P00000109876";
  const AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.0.6/CMCCIT";
  const LOCK = "CMCC_Run_Until_renewal_v1";
  const args = typeof $argument === "object" && $argument || {};
  const log = (slot, message) => console.log("[CMCC][" + (slot === "A" || slot === "B" ? slot : "运行") + "] " + message);
  const note = (slot, title, body) => {
    // Titles are fixed strings; do not mirror dynamic notification bodies.
    log(slot, title);
    $notification.post("中国移动" + (slot ? " · " + slot : ""), title, body);
  };
  const read = key => $persistentStore.read(key) || "";

  function token(cookie) {
    if (typeof cookie !== "string" || /[\x00-\x1f\x7f]/.test(cookie)) return "";
    const matches = [...cookie.matchAll(/(?:^|; *)QWHD_SESSION_TOKEN=([^; ]+)(?= *;| *$)/g)];
    return matches.length === 1 && matches[0][1] !== '""' ? matches[0][1] : "";
  }

  // Account authorization is captured only from an explicit in-App sign-in.
  const AUTH = {A: "CMCC_SSO_A_v1", B: "CMCC_SSO_B_v1"};
  const origin = "https://" + HOST;
  const bootstrap = origin + "/qwhdsso/login?dlwmh=true&actUrl=" + encodeURIComponent(REFERER);
  const loginPath = /^\/(?:qwhdsso\/)?appTokenLogin(?:[/?][A-Za-z0-9_~.%=&+/-]{1,600})?$/;

  function validSecret(value) {
    return typeof value === "string" && value.length > 0 && value.length < 12000 && !/[\x00-\x1f\x7f]/.test(value);
  }

  function savedAuth(slot) {
    try {
      const a = JSON.parse(read(AUTH[slot]));
      return a && a.params && (validSecret(a.jwt) || validSecret(a.ticket)) ? a : null;
    } catch (_) { return null; }
  }

  function captureAuth() {
    const url = typeof $request.url === "string" ? $request.url : "";
    const route = url.split("?")[0];
    if (route !== origin + "/qwhdsso/appTokenLogin" && route !== origin + "/qwhdsso/appTokenLogin/") return;
    if (String($request.method).toUpperCase() !== "POST") return;
    const slot = typeof args.captureSlot === "string" ? args.captureSlot.trim().toUpperCase() : "";
    const fail = reason => {
      log(slot, reason); // Only fixed diagnostic strings at call sites.
      note(slot, "续期授权未保存", reason);
    };
    if (slot !== "A" && slot !== "B") return fail("已命中登录请求，但授权槽不是 A 或 B。");
    if ($request.body == null || $request.body === "") return fail("已命中登录请求，但 Loon 未提供请求体。");
    if (typeof $request.body !== "string") return fail("已命中登录请求，但请求体不是文本。");
    let body;
    try { body = JSON.parse($request.body); }
    catch (_) { return fail("已命中登录请求，但请求体不是预期的 JSON。"); }
    if (!body || !/^[0-9a-f]{8,12}$/i.test(String(body.userCheckId))) return fail("已读到 JSON，但账号字段不符合预期。");
    const params = {};
    for (const key of ["provinceCode", "cityCode", "userCheckId", "carrierOperator", "appVersionCode"]) {
      const value = body[key];
      if (value == null && (key === "carrierOperator" || key === "appVersionCode")) continue;
      if (!["string", "number"].includes(typeof value) || !/^[A-Za-z0-9_.-]{1,24}$/.test(String(value))) return fail("已读到 JSON，但登录参数不符合预期。");
      params[key] = value;
    }
    params.userCheckId = String(params.userCheckId).toLowerCase();
    const previous = savedAuth(slot);
    const other = savedAuth(slot === "A" ? "B" : "A");
    const ticket = validSecret(body.token) ? body.token : "";
    const jwt = validSecret(body.jwtToken) ? body.jwtToken : "";
    if (!ticket && !jwt) return fail("已读到 JSON，但未发现可用续期授权。");
    if (other && (other.params.userCheckId === params.userCheckId ||
        (ticket && ticket === other.ticket) || (jwt && jwt === other.jwt))) {
      note(slot, "未保存续期授权", "这份授权已在另一槽，请核对当前号码。");
      return;
    }
    const same = previous && previous.params.userCheckId === params.userCheckId;
    const auth = {params, ticket: ticket || (same && previous.ticket) || "", jwt: jwt || (!ticket && same && previous.jwt) || ""};
    const value = JSON.stringify(auth);
    if (read(AUTH[slot]) === value) return note(slot, "续期授权已保存", "已有相同授权，请关闭捕获，再运行续期检查。");
    if ($persistentStore.write(value, AUTH[slot])) note(slot, "续期授权已保存", "请关闭捕获，再运行续期检查。");
    else note(slot, "续期授权未保存", "Loon 本机存储不可写。");
  }

  function exchangeHttp(method, url, body, cookie = "") {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), 12000);
      const headers = {"User-Agent": AGENT, "Accept-Language": "zh-CN,zh-Hans;q=0.9"};
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (cookie) headers.Cookie = cookie;
      const options = {url, headers, timeout: 10000, "auto-redirect": false, "auto-cookie": false};
      if (body !== undefined) options.body = JSON.stringify(body);
      try {
        $httpClient[method](options, (err, response, data) => {
          clearTimeout(timer);
          if (err || !response || typeof data !== "string") return reject(new Error("http"));
          resolve({status: Number(response.status ?? response.statusCode), headers: response.headers || {}, data});
        });
      } catch (error) {
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  function cookiePairs(headers) {
    const key = Object.keys(headers).find(k => k.toLowerCase() === "set-cookie");
    const values = [headers[key]].flat();
    const pairs = new Map();
    for (const line of values) {
      if (typeof line !== "string") continue;
      for (const part of line.split(/,(?=\s*[^=,;\s]+=)/)) {
        const match = /^\s*([A-Za-z0-9_-]+)=([^;\r\n]*)/.exec(part);
        if (match && validSecret(match[2])) pairs.set(match[1], match[2]);
      }
    }
    return pairs;
  }

  function serialize(pairs) {
    return [...pairs].map(([key, value]) => key + "=" + value).join("; ");
  }

  async function renew(slot, auth, ticketCheck = false) {
    log(slot, "续期：请求活动登录页");
    const loginWith = async (jwt, ticket) => {
      const start = await exchangeHttp("get", bootstrap);
      if (start.status !== 200) throw new Error("start");
      const path = /loginPath\s*=\s*['"]([^'"]+)['"]/.exec(start.data)?.[1];
      if (!path || !loginPath.test(path)) throw new Error("path");
      const login = origin + (path.startsWith("/qwhdsso/") ? path : "/qwhdsso" + path);
      const ssoCookies = serialize(cookiePairs(start.headers));
      let r;
      try { r = await exchangeHttp("post", login, {...auth.params, jwtToken: jwt, token: ticket}, ssoCookies); }
      catch (_) { log(slot, "续期诊断：登录请求未取得响应"); return null; }
      if (r.status !== 200) {
        log(slot, "续期诊断：登录 HTTP " + (Number.isInteger(r.status) && r.status >= 100 && r.status <= 599 ? r.status : "未知"));
        return null;
      }
      let obj;
      try { obj = JSON.parse(r.data); }
      catch (_) { log(slot, "续期诊断：登录响应不是 JSON"); return null; }
      if (!obj || obj.code !== "SUCCESS") {
        log(slot, obj?.code === "LOGIN_EXPIRED" ? "续期诊断：服务端报告登录已失效" : "续期诊断：服务端未确认登录成功");
        return obj?.code === "LOGIN_EXPIRED" ? {expired: true} : null;
      }
      if (!validSecret(obj.data?.jwt)) {
        log(slot, "续期诊断：登录成功但未返回可保存的续期授权");
        return null;
      }
      return obj.data;
    };
    const useJwt = !ticketCheck && validSecret(auth.jwt);
    log(slot, ticketCheck ? "对照：只尝试本机初始授权" : useJwt ? "续期：使用已保存的续期授权" : "续期：使用首次授权");
    let data = useJwt ? await loginWith(auth.jwt, "") : await loginWith(null, auth.ticket);
    if (useJwt && data?.expired && validSecret(auth.ticket)) {
      log(slot, "续期：收到明确过期结果，使用本机首次授权登录一次");
      data = await loginWith(null, auth.ticket);
    }
    if (!data || !validSecret(data.jwt)) throw new Error("renewal rejected");
    if (typeof data.url !== "string" ||
        !/^https:\/\/wx\.10086\.cn\/qwhdhub\/qwhdmark\/1021122301(?:\?[^#\s\\]+)?$/.test(data.url)) {
      log(slot, "续期诊断：活动地址不符合预期");
      throw new Error("unexpected activity");
    }
    // Keep the original authorization scoped to this account for explicit-expiry fallback.
    if (!ticketCheck && !$persistentStore.write(JSON.stringify({params: auth.params, jwt: data.jwt, ticket: auth.ticket || ""}), AUTH[slot])) {
      log(slot, "续期诊断：本机存储写入失败");
      throw new Error("storage");
    }
    log(slot, "续期：换取活动会话");
    const page = await exchangeHttp("get", data.url);
    if (!((page.status >= 200 && page.status < 300) || page.status === 302 || page.status === 303)) throw new Error("activity http");
    const cookie = serialize(cookiePairs(page.headers));
    if (!token(cookie)) throw new Error("no activity session");
    log(slot, "续期：活动会话已获取");
    return "QWHD_SESSION_TOKEN=" + token(cookie);
  }

  function post(path, cookie, body) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), 18000);
      try {
        $httpClient.post({
          url: BASE + path, body, "auto-redirect": false, "auto-cookie": false,
          headers: {
            Host: HOST, Accept: "*/*", "Content-Type": "application/json;charset=UTF-8",
            Origin: "https://" + HOST, Referer: REFERER, "login-check": "1",
            "x-requested-with": "XMLHttpRequest", "User-Agent": AGENT, Cookie: cookie
          }
        }, (err, resp, data) => {
          clearTimeout(timer);
          try {
            const status = Number(resp && (resp.status ?? resp.statusCode));
            if (err || !Number.isInteger(status) || status < 200 || status >= 300) throw new Error("http");
            const value = JSON.parse(data);
            if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("json");
            resolve(value);
          } catch (e) { reject(e); }
        });
      } catch (e) {
        clearTimeout(timer);
        reject(e);
      }
    });
  }

  async function runSlot(slot, cookie, date) {
    log(slot, "开始签到");
    let sign;
    try {
      sign = await post("/domark", cookie, JSON.stringify({date}));
    } catch (_) {
      note(slot, "⚠️ 签到结果未确认", "网络、超时或响应异常；未重试，请回 App 查签到状态。");
      return;
    }
    if (typeof sign.msg === "string" && /^今日已签到过[，,]无法再次签到[。！!]?$/.test(sign.msg.trim())) {
      note(slot, "今日已签到", "本次跳过；未检查剩余奖品或流量到账。");
      return;
    }
    if (sign.success !== true && !(sign.success == null && sign.code === "SUCCESS")) {
      const login = sign.code === "LOGIN_EXPIRED" || (typeof sign.msg === "string" && /需要去登录|登录已?失效|登录已?过期/.test(sign.msg));
      note(slot, "❌ 签到未成功", login ? "请重新授权该槽。" : "活动未确认签到，请在 App 核对登录状态和活动资格。");
      return;
    }
    const awards = sign.data && sign.data.taskAwardChance;
    if (awards == null || (Array.isArray(awards) && !awards.length)) {
      note(slot, "✅ 签到成功", "本次未返回可领取奖励。");
      return;
    }
    const id = Array.isArray(awards) && awards[0] && awards[0].id;
    if ((typeof id !== "string" && typeof id !== "number") || !/^[A-Za-z0-9_-]+$/.test(String(id))) {
      note(slot, "✅ 签到成功", "奖品标识异常，未领取，请回 App 核对。");
      return;
    }
    log(slot, "开始领奖");
    try {
      const award = await post("/taskAward/" + id, cookie, "{}");
      if (award.success !== true) {
        note(slot, "✅ 签到成功 · 领奖未成功", "请回 App 查看奖品。");
        return;
      }
      const prize = award.data && award.data.prizeName;
      const label = typeof prize === "string" && /^[\p{L}\p{N} +·（）()._-]{1,40}$/u.test(prize) &&
        !/\d{7,}/.test(prize) && !prize.includes(token(cookie)) ? prize + "；" : "";
      note(slot, "✅ 签到+领奖成功", label + "请在 App 核对奖品和到账。");
    } catch (_) {
      note(slot, "✅ 签到成功 · 领奖结果未确认", "未重试，请先回 App 查看奖品。");
    }
  }

  const ticketCheck = args.ticketCheck === true || args.ticketCheck === "true";
  async function run() {
    // Require an explicit capture-off argument so a misconfigured task fails closed.
    if (args.capture !== false && args.capture !== "false") {
      note("", "未运行签到", "请先关闭「捕获登录状态」，并确认已正确加载插件。");
      return;
    }
    const now = new Date();
    if (Number(read(LOCK)) > now.getTime()) {
      note("", "已有任务在运行", "请勿同时手动和定时运行。");
      return;
    }
    if (!$persistentStore.write(String(now.getTime() + 230000), LOCK)) {
      note("", "未运行签到", "Loon 未能写入本机运行标记。");
      return;
    }
    try {
      const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, "0")).join("");
      const accounts = (ticketCheck ? ["A"] : ["A", "B"]).map(slot => [slot, savedAuth(slot)]);
      const seen = new Set();
      for (const [slot, auth] of accounts) {
        if (!auth) {
          if (slot === "A") note(slot, "未配置续期授权", "请先完成本机授权；旧活动 Cookie 不用于续期。");
          continue;
        }
        if (seen.has(auth.params.userCheckId)) {
          note(slot, "跳过重复账号", "请重新核对槽位。");
          continue;
        }
        seen.add(auth.params.userCheckId);
        if (ticketCheck && !validSecret(auth.ticket)) {
          note(slot, "没有初始授权可对照", "未发出登录请求；请勿反复运行。");
          continue;
        }
        let cookie;
        try { cookie = await renew(slot, auth, ticketCheck); }
        catch (_) {
          note(slot, "续期未确认", "未签到、未重试。若再次失败，请在 App 内重新授权。");
          continue;
        }
        if (ticketCheck || args.checkOnly === true || args.checkOnly === "true") note(slot, "✅ 活动会话续期成功", "只检查会话，未签到或领奖。");
        else await runSlot(slot, cookie, date);
      }
    } finally {
      $persistentStore.write("", LOCK);
    }
  }

  const mode = typeof $request !== "undefined" ? "授权捕获" :
    ticketCheck ? "A 槽初始授权对照" : (args.checkOnly === true || args.checkOnly === "true") ? "只检查续期" : "续期并签到";
  log("", VERSION + " | " + new Date().toISOString() + " | " + mode);
  if (typeof $request !== "undefined") {
    try { captureAuth(); }
    catch (_) { note("", "授权保存异常", "请检查 Loon 本机存储。"); }
    finally { $done({}); }
  } else {
    run().catch(() => note("", "运行异常", "请检查 Loon 并回 App 核对签到状态。"))
      .finally(() => $done());
  }
})();
