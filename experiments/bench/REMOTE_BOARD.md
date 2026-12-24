# 在公司查看实时榜单

## 独立密码入口

从项目根目录运行。密码入口使用正式版 cloudflared 和独立的本机 HTTP 服务。Cloudflare 负责 HTTPS 和隧道，Mac 负责验证密码。登录页面可公开访问，榜单页面及成绩数据需要登录。

```sh
python3 -B experiments/bench/remote_board.py start --password
python3 -B experiments/bench/remote_board.py status --password
python3 -B experiments/bench/remote_board.py stop --password
```

启动后请等待域名生效，再用 status 查看地址。手机可扫描 `.local/remote-board-password/qr.png`。扫码后确认地址是本次启动的 HTTPS 地址。二维码只包含地址。

首次启动会在 `~/.config/backend-model-eval/board-password.txt` 生成 24 位随机密码，仅本人可读。Mac 上可用以下命令复制。只在本次入口的登录页粘贴，勿发送到聊天、日志或代码库。

```sh
pbcopy < ~/.config/backend-model-eval/board-password.txt
```

登录有效期从登录时算起，最长 7 天。每台浏览器单独登录，关闭无痕窗口、清理 Cookie、退出或重启服务会使会话失效。退出按钮位于榜单下方。连续一分钟内累计 15 次密码错误会临时限制新登录。登录会话保存在内存，最多保留 64 个。

更换密码时先停止密码入口，移走原密码文件并重新启动。新地址和新密码都需要重新获取。停用密码入口不会关闭邮箱入口。三个入口分别由 `--password`、`--ios` 和不带附加参数的命令管理。请保持 Mac 醒着且联网。

## Cloudflare 邮箱入口

在家里的 Mac 上，从项目根目录运行。需要 Python 3、Swift 和支持 --allowed-mail 的 cloudflared 2026.9.2 或更新版。优先使用 .local/remote-board/cloudflared。

```sh
python3 -B experiments/bench/remote_board.py start
python3 -B experiments/bench/remote_board.py status
python3 -B experiments/bench/remote_board.py stop
```

首次启动输入单个邮箱。本机 .local/remote-board/mail 保存白名单，修改前先 stop。启动时 cloudflared 会把该地址提交给 Cloudflare 用于登录验证。外网访问会经过 Cloudflare。启动不会发题，也不会修改局域网服务。只有正式榜纳入的成绩才会展示。

启动和查询都会检查首页和 /scores.json 的匿名登录跳转。通过后显示网址和本地二维码路径。在公司浏览器中打开网址，用指定邮箱接收验证码。验证码只在 Cloudflare 登录页填写。Mac 需保持联网和唤醒，注销、重启或关闭隧道后需重新启动并获取新地址。

如果只看到后台运行中，稍后再执行 status。HTTP 000 表示未收到有效 HTTP 响应，可检查 DNS 和网络。新域名可能在隧道连接后数分钟才生效。保留同一进程，稍后再查，重启会换域名并重新等待。查看 .local/remote-board/service.log 排查连接情况。不要公开日志或删除邮箱限制。Quick Tunnel 不保证可用性。

## iPhone 登录兼容测试

如果邮箱验证后返回 Bad Request，且本机日志同时显示 `0 authentication-state cookies`，可以使用独立的手机测试链接。此版本基于 cloudflared 2026.12.2 的本地修改，非官方发行版。已安装时无需重复构建。新机器需取得本仓库的 `remote_mobile` 目录并安装 Go 和 macOS 命令行工具，运行 `sh experiments/bench/remote_mobile/build.sh`。构建使用固定版本、源码摘要和本地补丁。

```sh
python3 -B experiments/bench/remote_board.py start --ios
python3 -B experiments/bench/remote_board.py status --ios
python3 -B experiments/bench/remote_board.py stop --ios
```

手机与普通入口共用本机邮箱名单，各自使用独立域名和进程。手机端从新链接首页点「前往邮箱验证」，仅在 Cloudflare 登录页输入验证码。如果随后出现「继续登录」，请在 60 秒内点击。过期后从首页重新登录。

当跨站返回时没有携带本次登录的 Cookie，测试客户端会在内存暂存原始回调表单，最多 32 份，每份最多 4 KiB，60 秒后删除。继续页仅含一次性随机编号。再次提交时按原流程检查浏览器实际发送的 Cookie、Cloudflare 返回的签名及邮箱权限。仍缺少 Cookie 时拒绝登录。不会把临时编号或验证结果放入网址。检查日志请用本机 `.local/remote-board-ios/service.log`。关闭测试入口不影响普通入口。
