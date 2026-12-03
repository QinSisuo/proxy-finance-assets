/* Offline Loon VM tests. No credentials or real operator requests. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(__dirname + "/ChinaMobile_Checkin.js", "utf8");
const plug = fs.readFileSync(__dirname + "/ChinaMobile_Checkin.plugin", "utf8");
assert.match(plug, /^capture=switch,false,/m);
assert.match(plug, /^daily=switch,false,/m);
assert.match(plug, /^hostname=wx\.10086\.cn$/m);
for (const line of plug.split("\n").filter(l => l.includes(" then script("))) {
  assert.match(line, /\/china-mobile-checkin-v2\/china-mobile-checkin\/ChinaMobile_Checkin\.js\?v=2\.0\.0-beta\.1/);
}
assert.equal(plug.split(" then script(").length - 1, 3);
assert.match(plug, /\{\$\{captureSlot\}\}\) with enable=\$\{capture\}/);
assert.match(plug, /^cron \$\{schedule\}.*\{\$\{capture\}\}\) with enable=\$\{daily\}/m);

const A = "CMCC_Cookie", B = "CMCC_Cookie_B_v2", LOCK = "CMCC_Run_Until_v2";
const a = "QWHD_SESSION_TOKEN=fake-secret-a; extra=same";
const b = "QWHD_SESSION_TOKEN=fake-secret-b; extra=same";
const app = "https://wx.10086.cn/qwhdhub/qwhdmark/example";
const duplicates = {success: false, msg: "今日已签到过，无法再次签到"};
const signed = {success: true, data: {taskAwardChance: []}};
const canClaim = id => ({success: true, data: {taskAwardChance: [{id}, {id: "ignored"}]}});
const claimed = prizeName => ({success: true, data: {prizeName}});
function req(Cookie, url = app) { return {url, headers: {Cookie}}; }

async function run({initial, argument = {capture: false}, request, responses = [], failWrite} = {}) {
  const data = {...initial}, calls = [], notes = [], logs = [];
  let count = 0, unexpected = 0, finish;
  const completed = new Promise(resolve => { finish = resolve; });
  const context = {
    $argument: argument,
    $persistentStore: {
      read: key => data[key],
      write: (value, key) => {
        if (key === failWrite) return false;
        data[key] = value;
        return true;
      }
    },
    $notification: {post: (...args) => notes.push(args.join(" "))},
    $httpClient: {post: (options, callback) => {
      calls.push(options);
      const result = responses[calls.length - 1];
      if (result === undefined) { unexpected++; callback("unexpected"); return; }
      if (result === "timeout") return;
      if (result === "network") { callback("fake-secret-a"); return; }
      if (result.raw !== undefined) { callback(null, {status: result.status || 200}, result.raw); return; }
      callback(null, {status: 200}, JSON.stringify(result));
    }},
    console: {log: line => logs.push(line)},
    setTimeout: fn => setImmediate(fn),
    clearTimeout: clearImmediate,
    $done: () => { count++; finish(); }
  };
  if (request) context.$request = request;
  vm.runInNewContext(source, context);
  let watchdog;
  try {
    await Promise.race([completed, new Promise((_, reject) => {
      watchdog = setTimeout(() => reject(new Error("VM did not call $done")), 500);
    })]);
  } finally { clearTimeout(watchdog); }
  assert.equal(count, 1);
  assert.equal(unexpected, 0);
  assert.equal(calls.length, responses.length);
  for (const call of calls) {
    assert.match(call.url, /^https:\/\/wx\.10086\.cn\/qwhdhub\/api\/mark\/mark31\/(?:domark|taskAward\/[\w-]+)$/);
    if (call.url.endsWith("/domark")) assert.match(JSON.parse(call.body).date, /^\d{8}$/);
    else assert.equal(call.body, "{}");
  }
  assert.doesNotMatch(notes.concat(logs).join("\n"), /fake-secret|QWHD_SESSION_TOKEN/);
  return {data, calls, text: notes.join("\n")};
}

const tests = {
  "reuse v1 session in A without B": async () => {
    const r = await run({initial: {[A]: a}, responses: [signed]});
    assert.equal(r.calls[0].headers.Cookie, a);
    assert.match(r.text, /· A.*签到成功/);
    assert.doesNotMatch(r.text, /· B/);
    assert.equal(r.data[A], a);
  },
  "capture B without overwriting A": async () => {
    const r = await run({initial: {[A]: a}, request: req(b), argument: {captureSlot: "B"}});
    assert.equal(r.data[A], a); assert.equal(r.data[B], b);
    assert.match(r.text, /· B.*登录状态已保存/);
  },
  "capture A without overwriting B": async () => {
    const r = await run({initial: {[B]: b}, request: req(a), argument: {captureSlot: "A"}});
    assert.equal(r.data[A], a); assert.equal(r.data[B], b);
  },
  "skip no target, unsafe headers and mutation traffic": async () => {
    for (const [slot, request] of [
      ["off", req(b)], ["B", req("other=QWHD_SESSION_TOKEN=bad")], ["B", req(b + "\r\n")],
      ["B", req(b + "; QWHD_SESSION_TOKEN=duplicate")],
      ["B", req(b, "https://wx.10086.cn/qwhdhub/api/mark/mark31/taskAward/abc")],
      ["B", req(b, "https://wx.10086.cn/qwhdhub/api/mark/mark31/domark")]
    ]) {
      const r = await run({request, argument: {captureSlot: slot}});
      assert.equal(r.data[B], undefined); assert.equal(r.text, "");
    }
  },
  "duplicate token refuses B capture even with changed other cookies": async () => {
    const r = await run({initial: {[A]: a, [B]: b}, request: req(a.replace("same", "new")), argument: {captureSlot: "B"}});
    assert.equal(r.data[B], b); assert.match(r.text, /已在另一槽/);
  },
  "failed storage does not announce save": async () => {
    const r = await run({request: req(b), argument: {captureSlot: "B"}, failWrite: B});
    assert.equal(r.data[B], undefined); assert.match(r.text, /保存失败/);
  },
  "both account-specific claims are sequential": async () => {
    const r = await run({initial: {[A]: a, [B]: b}, responses: [canClaim("forA"), claimed("4签1GB日包"), canClaim("forB"), claimed("500MB")]});
    assert.deepEqual(r.calls.map(c => [c.url.split("/").at(-1), c.headers.Cookie]),
      [["domark", a], ["forA", a], ["domark", b], ["forB", b]]);
    assert.match(r.text, /· A.*4签1GB日包[\s\S]*· B.*500MB/);
    assert.equal(r.data[LOCK], "");
  },
  "A expiry or duplicate does not affect B": async () => {
    for (const first of [{success: false, msg: "需要去登录"}, duplicates]) {
      const r = await run({initial: {[A]: a, [B]: b}, responses: [first, signed]});
      assert.match(r.text, /· A.*(?:重新授权|今日已签到)/);
      assert.match(r.text, /· B.*签到成功/);
      assert.equal(r.calls[1].headers.Cookie, b);
    }
  },
  "A claim transport failure does not affect B or retry": async () => {
    for (const result of ["timeout", "network", {status: 500, raw: '{"success":true}'}]) {
      const r = await run({initial: {[A]: a, [B]: b}, responses: [canClaim("forA"), result, signed]});
      assert.match(r.text, /· A.*领奖结果未确认[\s\S]*· B.*签到成功/);
    }
  },
  "A HTTP sign failure and malformed sign do not claim": async () => {
    for (const result of [{status: 401, raw: '{"success":true}'}, {raw: "[]"}, {raw: "non-json"}]) {
      const r = await run({initial: {[A]: a, [B]: b}, responses: [result, signed]});
      assert.match(r.text, /· A.*签到结果未确认[\s\S]*· B.*签到成功/);
    }
  },
  "B alone can run": async () => {
    const r = await run({initial: {[B]: b}, responses: [signed]});
    assert.match(r.text, /· A.*未授权[\s\S]*· B.*签到成功/);
    assert.equal(r.calls[0].headers.Cookie, b);
  },
  "same stored token is never run twice": async () => {
    const r = await run({initial: {[A]: a, [B]: a.replace("same", "different")}, responses: [signed]});
    assert.match(r.text, /· B.*跳过重复会话/);
  },
  "enabled capture or missing config blocks mutations": async () => {
    for (const argument of [{capture: true}, {}, "invalid"]) {
      const r = await run({initial: {[A]: a}, argument});
      assert.match(r.text, /未运行签到/);
    }
  },
  "active lease or lock write failure blocks mutations": async () => {
    const busy = await run({initial: {[A]: a, [LOCK]: String(Date.now() + 60000)}});
    assert.match(busy.text, /已有任务/);
    const failed = await run({initial: {[A]: a}, failWrite: LOCK});
    assert.match(failed.text, /未运行签到/);
  },
  "refuse unsafe award path and never echo session from response": async () => {
    const unsafe = await run({initial: {[A]: a}, responses: [canClaim("../wrong")]});
    assert.match(unsafe.text, /奖品标识异常/);
    const hidden = await run({initial: {[A]: a}, responses: [canClaim("forA"), claimed("fake-secret-a")]});
    assert.match(hidden.text, /签到\+领奖成功/);
  }
};
(async () => {
  for (const [name, test] of Object.entries(tests)) {
    await test();
    console.log("PASS:", name);
  }
  console.log(Object.keys(tests).length + " cases passed (offline Loon simulation).");
})().catch(e => { console.error(e); process.exitCode = 1; });
