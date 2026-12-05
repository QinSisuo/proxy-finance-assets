const vm=require("node:vm"), fs=require("node:fs"), assert=require("node:assert/strict");
const source=fs.readFileSync(__dirname+"/ChinaMobile_Checkin.js","utf8");
const plug=fs.readFileSync(__dirname+"/ChinaMobile_Checkin.plugin","utf8");
assert.match(plug,/requires_body=true/); assert.match(plug,/checkOnly=switch,true/); assert.match(plug,/daily=switch,false/);
const host="https://wx.10086.cn", landing=host+"/qwhdhub/qwhdmark/1021122301?token=test";
const A="CMCC_SSO_A_v1", B="CMCC_SSO_B_v1";
const a={userCheckId:"ffffffffa",provinceCode:"021",cityCode:"021"};
const b={...a,userCheckId:"ffffffffb"};
const seed=(params,jwt,ticket="")=>JSON.stringify({params,jwt,ticket});
const start=[200,"loginPath = '/appTokenLogin?sid=test'",{"Set-Cookie":"SID=mock; Path=/"}];
const ok=(jwt,url=landing)=>[200,JSON.stringify({code:"SUCCESS",data:{jwt,url}})];
const cookie=[302,"",{"Set-Cookie":["foo=x; Path=/","QWHD_SESSION_TOKEN=mock-cookie; Path=/"]}];
async function run({data={},args={capture:false},request,fixtures=[]}={}){
  const store={...data}, calls=[], notes=[], logs=[];
  let done;
  const completion=new Promise(r=>{done=r;});
  const http=method=>(opts,cb)=>{
    calls.push({method,...opts});
    const f=fixtures[calls.length-1];
    if(!f)return cb("unexpected");
    cb(null,{status:f[0],headers:f[2]},f[1]);
  };
  const ctx={$argument:args,$httpClient:{get:http("get"),post:http("post")},
    $persistentStore:{read:k=>store[k],write:(v,k)=>{store[k]=v;return true;}},
    $notification:{post:(...x)=>notes.push(x.join(" "))},console:{log:x=>logs.push(x)},setTimeout,clearTimeout,$done:done};
  if(request)ctx.$request=request;
  vm.runInNewContext(source,ctx);
  await completion;
  assert.equal(calls.length,fixtures.length);
  assert.doesNotMatch([...notes,...logs].join(" "),/mock-cookie|sensitive|fffffff/);
  for(const c of calls){assert.equal(new URL(c.url).origin,host); assert.equal(c["auto-cookie"],false); assert.equal(c["auto-redirect"],false);}
  return {store,calls,notes:notes.join("\n"),logs:logs.join("\n")};
}
(async()=>{
  const request={url:host+"/qwhdsso/appTokenLogin?sid=test",method:"POST",body:JSON.stringify({...a,token:"sensitive-ticket",unused:"x"})};
  const captured=await run({request,args:{captureSlot:"A"}});
  assert.deepEqual(JSON.parse(captured.store[A]),JSON.parse(seed(a,"","sensitive-ticket")));
  const duplicate=await run({data:captured.store,request,args:{captureSlot:"B"}});
  assert.equal(duplicate.store[B],undefined);
  const checked=await run({data:captured.store,args:{capture:false,checkOnly:true},fixtures:[start,ok("rotated-A"),cookie]});
  assert.deepEqual(JSON.parse(checked.store[A]),JSON.parse(seed(a,"rotated-A","sensitive-ticket")));
  assert.equal(JSON.parse(checked.calls[1].body).token,"sensitive-ticket");
  assert.equal(checked.calls[1].headers.Cookie,"SID=mock");
  assert.match(checked.notes,/只检查会话/);
  assert.match(checked.logs,/只检查续期[\s\S]*\[A\].*活动会话已获取/);
  assert.doesNotMatch(checked.logs,/开始签到|开始领奖|rotated-A|sid=test/);
  const signed=await run({data:{[A]:seed(a,"old-A"),[B]:seed(b,"old-B")},fixtures:[start,[200,'{"code":"LOGIN_EXPIRED"}'],start,ok("rotated-B"),cookie,[200,'{"success":true,"data":{"taskAwardChance":[{"id":"prize"}]}}'],[200,'{"success":true}']]});
  assert.deepEqual(JSON.parse(signed.store[A]),JSON.parse(seed(a,"old-A")));
  assert.deepEqual(JSON.parse(signed.store[B]),JSON.parse(seed(b,"rotated-B")));
  assert.match(signed.notes,/· A.*续期未确认[\s\S]*· B.*签到\+领奖成功/);
  assert.match(signed.logs,/\[A\].*续期未确认[\s\S]*\[B\].*开始领奖/);
  assert.doesNotMatch(signed.logs,/old-A|old-B|rotated-B|prize/);
  assert.equal(signed.calls[5].headers.Cookie,"QWHD_SESSION_TOKEN=mock-cookie");
  for(const fixtures of [[[200,"loginPath = '//other.example/appTokenLogin'"]],[start,ok("x","https://other.example/")],[start,ok("x"),[200,"",{}]],[start,ok("x"),[307,"",{Location:"https://other.example/"}]]]){
    const r=await run({data:{[A]:seed(a,"old")},fixtures}); assert.match(r.notes,/续期未确认/);
  }
  await run({data:{[A]:seed(a,"old")},args:{capture:true}});
  for (const [body, args, message] of [
    [undefined,{captureSlot:"A"},/未提供请求体/],
    ["not-json",{captureSlot:"A"},/不是预期的 JSON/],
    [JSON.stringify({token:"sensitive-ticket"}),{captureSlot:"A"},/账号字段不符合预期/],
    [JSON.stringify(a),{captureSlot:"A"},/未发现可用续期授权/],
    [request.body,{},/授权槽不是 A 或 B/]
  ]) {
    const state = await run({request:{...request, body},args});
    assert.match(state.notes,message);
    assert.equal(state.store[A],undefined);
  }
  const query = await run({request:{...request,url:host+"/qwhdsso/appTokenLogin?sid="+ "x".repeat(700)},args:{captureSlot:"A"}});
  assert.match(query.notes,/续期授权已保存/);
  assert.match(signed.logs,/服务端报告登录已失效/);
  for (const [response, reason] of [
    [[403,"sensitive-response"], /登录 HTTP 403/],
    [[200,"sensitive-response"], /登录响应不是 JSON/],
    [[200,'{"code":"sensitive-response"}'], /服务端未确认登录成功/],
    [ok(""), /未返回可保存的续期授权/]
  ]) {
    const r = await run({data:{[A]:seed(a,"old")},fixtures:[start,response]});
    assert.match(r.logs,reason);
    assert.doesNotMatch(r.logs,/sensitive-response/);
    assert.equal(r.store[A],seed(a,"old"));
  }
  const backed = await run({data:{[A]:seed(a,"old","sensitive-ticket")},args:{capture:false,checkOnly:true},
    fixtures:[start,[200,'{"code":"LOGIN_EXPIRED"}'],start,ok("new"),cookie]});
  assert.match(backed.logs,/使用本机首次授权登录一次/);
  assert.equal(JSON.parse(backed.calls[3].body).token,"sensitive-ticket");
  assert.equal(backed.store[A],seed(a,"new","sensitive-ticket"));
  const noFallback = await run({data:{[A]:seed(a,"old","sensitive-ticket")},
    fixtures:[start,[200,'{"code":"CHALLENGE_REQUIRED"}']]});
  assert.doesNotMatch(noFallback.logs,/使用本机首次授权登录一次/);
  const saved = seed(a,"old","sensitive-ticket");
  const probe = await run({data:{[A]:saved,[B]:seed(b,"old-B")},args:{capture:false,ticketCheck:true},
    fixtures:[start,ok("new"),cookie]});
  assert.equal(probe.store[A],saved);
  assert.equal(JSON.parse(probe.calls[1].body).jwtToken,null);
  assert.equal(JSON.parse(probe.calls[1].body).token,"sensitive-ticket");
  assert.doesNotMatch(probe.logs,/开始签到|开始领奖|\[B\]/);
  assert.match((await run({data:{[A]:seed(a,"old")},args:{capture:false,ticketCheck:true}})).logs,/没有初始授权可对照/);
  console.log("23 offline cases passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
