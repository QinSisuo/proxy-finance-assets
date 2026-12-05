# 中国移动「签到有礼」· Loon 双号续期候选 2.1.0-beta.1

在独立分支 china-mobile-checkin-renewal 开发，不改 main 或已验证的双号分支。参考 [Rex-Du/cmcc-auto-web](https://github.com/Rex-Du/cmcc-auto-web) 和 [mli84/cmcc-auto-checkin](https://github.com/mli84/cmcc-auto-checkin) 的同活动 SSO 流程，独立适配 Loon。两个社区实现不是运营商公开 API，也不等于 iPhone 真机验证。

首次验证仅做 A：停用旧插件，保持新版定时关闭；授权槽填 A，开启捕获，通过中国移动 App 本人登录进入「签到有礼」，看到续期授权保存后关闭捕获。旧版活动 Cookie 不会转成续期凭据；不发送 App 票据、手机号、JWT 或抓包。手动运行默认只换新活动会话，不签到领奖，但会轮换本机凭据。

检查通过后，在下一自然日不打开 App、不重新授权，关闭「手动只检查续期」，手动运行并核对奖品。再验证定时连续跨日，最后接入 B。网络失败、凭据拒绝或未知活动地址均停止该槽，不自动重试，另一槽继续。仅本机分槽存储；换得新凭据后丢弃初始票据。Loon 持久化存储不是系统钥匙串。

目前仅离线验证，候选分支未推送。运行 node test.js 不发送运营商请求。
