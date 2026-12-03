// Loon dual-account candidate, based on Curtinp118 cmcc.js.
(function () {
  "use strict";
  const VERSION = "2.0.0-beta.1";
  const HOST = "wx.10086.cn";
  const BASE = "https://" + HOST + "/qwhdhub/api/mark/mark31";
  const REFERER = "https://wx.10086.cn/qwhdhub/qwhdmark/1021122301?channelId=P00000109876";
  const AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.0.6/CMCCIT";
  const KEYS = {A: "CMCC_Cookie", B: "CMCC_Cookie_B_v2"};
  const LOCK = "CMCC_Run_Until_v2";
  const args = typeof $argument === "object" && $argument || {};
  const note = (slot, title, body) => $notification.post("中国移动" + (slot ? " · " + slot : ""), title, body);
  const read = key => $persistentStore.read(key) || "";

  function token(cookie) {
    if (typeof cookie !== "string" || /[\x00-\x1f\x7f]/.test(cookie)) return "";
    const matches = [...cookie.matchAll(/(?:^|; *)QWHD_SESSION_TOKEN=([^; ]+)(?= *;| *$)/g)];
    return matches.length === 1 && matches[0][1] !== '""' ? matches[0][1] : "";
  }

  function capture() {
    if (!/^https:\/\/wx\.10086\.cn\/qwhdhub\/(?![^?#]*\/(?:domark|taskAward)(?:[/?#]|$))/.test($request.url || "")) return;
    const slot = typeof args.captureSlot === "string" ? args.captureSlot.trim().toUpperCase() : "";
    if (slot !== "A" && slot !== "B") return;
    const headers = $request.headers || {};
    const key = Object.keys(headers).find(k => k.toLowerCase() === "cookie");
    const cookie = headers[key];
    const id = token(cookie);
    if (!id) return;
    if (id === token(read(KEYS[slot === "A" ? "B" : "A"]))) {
      note(slot, "未保存", "这份登录状态已在另一槽，请确认 App 已切到目标号码。");
      return;
    }
    if (cookie.trim() === read(KEYS[slot])) return;
    if ($persistentStore.write(cookie.trim(), KEYS[slot])) {
      note(slot, "✅ 登录状态已保存", "请关闭捕获，再切换号码。");
    } else {
      note(slot, "保存失败", "Loon 未能写入本机存储。");
    }
  }

  function post(path, cookie, body) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), 18000);
      try {
        $httpClient.post({
          url: BASE + path, body,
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
    if (!$persistentStore.write(String(now.getTime() + 120000), LOCK)) {
      note("", "未运行签到", "Loon 未能写入本机运行标记。");
      return;
    }
    try {
      const a = read(KEYS.A);
      const b = read(KEYS.B);
      const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, "0")).join("");
      if (token(a)) await runSlot("A", a, date);
      else note("A", "未授权", "请捕获 A 槽的登录状态。");
      if (!token(b)) return;
      if (token(a) === token(b)) {
        note("B", "跳过重复会话", "两个槽的会话相同，请重新授权 B。");
        return;
      }
      await runSlot("B", b, date);
    } finally {
      $persistentStore.write("", LOCK);
    }
  }

  console.log("CMCC " + VERSION);
  if (typeof $request !== "undefined") {
    try { capture(); }
    catch (_) { note("", "授权保存异常", "请检查 Loon 本机存储。"); }
    finally { $done({}); }
  } else {
    run().catch(() => note("", "运行异常", "请检查 Loon 并回 App 核对签到状态。"))
      .finally(() => $done());
  }
})();
