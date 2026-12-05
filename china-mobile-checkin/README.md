# 中国移动「签到有礼」· Loon 双号续期候选 2.1.0-beta.5

在独立分支 china-mobile-checkin-renewal 开发，不改 main 或已验证的双号分支。参考 [Rex-Du/cmcc-auto-web](https://github.com/Rex-Du/cmcc-auto-web) 和 [mli84/cmcc-auto-checkin](https://github.com/mli84/cmcc-auto-checkin) 的同活动 SSO 流程，独立适配 Loon。两个社区实现不是运营商公开 API，也不等于 iPhone 真机验证。

首次验证仅做 A：停用旧插件，保持新版定时关闭；授权槽填 A，开启捕获，通过中国移动 App 本人登录进入「签到有礼」，看到续期授权保存后关闭捕获。旧版活动 Cookie 不会转成续期凭据；不发送 App 票据、手机号、JWT 或抓包。手动运行默认只换新活动会话，不签到领奖，但会轮换本机凭据。

检查通过后，在下一自然日不打开 App、不重新授权，关闭「手动只检查续期」，手动运行并核对奖品。再验证定时连续跨日，最后接入 B。网络失败、未知业务拒绝或活动地址异常时停止该槽，另一槽继续。仅当服务器明确报告 LOGIN_EXPIRED 时，才用本机同槽初始授权重新登录一次；旧候选已经丢弃初始授权，需重新授权一次才能测试备用路径。仅本机分槽存储。Loon 持久化存储不是系统钥匙串。

备用路径仅离线验证，尚未真机验证。运行 node test.js 不发送运营商请求。
