# 字幕助手 · SubtitleCat for 飞牛 fnOS

基于 https://www.subtitlecat.com 的中文字幕搜索 / 下载工具，打包为飞牛 fnOS 原生应用。
核心能力：扫描影片目录 → 列出每个影片是否已有字幕 → 按“番号带杠/不带杠”两种写法搜索 →
选一个结果 → 下载中文字幕并按规范重命名放回影片同目录 → 本地记录下载历史。

## 功能对照需求

1. 搜索 / 选择 / 下载字幕到影片文件夹：Web UI「扫描影片」→「搜索字幕」→ 选语言/下载。
2. 选目录 → 点「开始收集此目录（递归）」→ 生成影片清单，标注 已有中文 / 有字幕无中文 / 无字幕；
   对某个影片搜索（带杠+不带杠两种结果合并成一个列表，带来源标签），选定后下载中文字幕到影片目录；
   自动按 <影片名>.zh.srt 规范重命名；旧字幕可一键「重命名」规范；结果写入本地 downloads.jsonl 作索引，
   搜索列表里已下载过的条目会显示「已下载过」。
3. 番号两种写法都搜：输入 juq-519 会自动同时搜 juq-519 与 juq519；两个都列出，自行选择。默认下载中文。
4. 代理：支持 HTTP / HTTPS / SOCKS4 / SOCKS5，可填地址端口及账号密码，「测试代理」按钮会取出口 IP 并检测 SubtitleCat 可达性。
5. 飞牛原生应用：本目录即 fnOS 应用工程，subtitlecat/ 为打包骨架；选择文件夹用应用内的目录浏览器（读取飞牛授权的共享目录）。

## 目录结构

~~~
subtitlecat-fnos/
  package.json          后端依赖与脚本
  src/                  Node 后端源码
    server.js           Express 服务（API + 静态页面 + 端口监听）
    config.js           配置读写（代理/请求参数/devRoots）
    history.js          下载历史（downloads.jsonl 索引）
    naming.js           番号变体、语言探测、规范字幕命名、SRT 归一化
    scan.js             递归扫描影片、匹配同名字幕、判断中文
    neta.js             代理 Agent、限速、带重试的 HTTP 抓取、代理测试
    subtitlecat.js      SubtitleCat 搜索/详情/下载解析
  public/               前端（index.html / style.css / app.js）
  scripts/build-fpk.mjs 组装 app/server 并调用 fnpack 打包
  subtitlecat/          fnOS 应用骨架（manifest / cmd / config / app/ui）
    manifest
    cmd/main           启停脚本（优先使用内置 node，监听 APP_PORT，默认 8797）
    config/            privilege、resource
    app/ui/config      飞牛入口（type=url, port ${APP_PORT}, url "/"）
    app/server/        构建时由 scripts/build-fpk.mjs 生成（src/public/node_modules/runtime，含内置 node）
~~~

## 本地开发 / 运行

~~~
npm install
npm start            # 默认 http://127.0.0.1:8797
~~~

可用环境变量：
- PORT 监听端口（默认 8797）
- SC_DATA_DIR 历史数据目录（默认 cwd/data 或 $TRIM_PKGVAR）
- SC_CONFIG_DIR 配置目录（默认 $TRIM_PKGETC 或 cwd/data）
- APP_PORT 飞牛向导填写的 Web 端口（等同 PORT，默认 8797）
- TRIM_DATA_SHARE_PATHS / TRIM_DATA_ACCESSIBLE_PATHS 授权目录（用英文冒号分隔）；为空时 Windows 回退列盘符，Linux 探测 /vol1../vol9，最后才回退 /

在「扫描影片」页点根目录标签或手动输入绝对路径即可浏览（开发模式下直接填影片文件夹路径）。

## 构建 fnOS 安装包（.fpk）

~~~
npm run build
# 等价于：先把 src/public/node_modules 组装进 subtitlecat/app/server，再
# fnpack build --nosign -d ./subtitlecat
~~~

产物：subtitlecat.fpk（在工程根目录，约 45MB，已内置 node 运行时）。正式分发时去掉 --nosign 并配置开发者证书
（fnpack cert import -key developer.key -crt developer.crt），同时把 manifest 的 platform
改为目标架构（x86 / arm / all 等）。

## 安装到飞牛

1. 飞牛「应用中心 / 手动安装」上传 subtitlecat.fpk；
2. 已内置 Node.js 22 Linux 运行时（app/server/runtime/bin/node），无需再安装 node 依赖；
3. 打开「字幕助手」，在「扫描影片」页选择影片目录；
4. 首次使用建议到「代理设置」填好代理并点「测试代理」（国内直连 SubtitleCat 常被 Cloudflare 拦截）。

## 字幕命名规范

下载后保存为：<视频基名>.<语言标签>.<扩展名>，例如：
- JUQ-519.FHD.mp4 → JUQ-519.FHD.zh.srt
- 繁体中文 → *.zh-TW.srt；其他语言用其标签（en/ja/…），未知 und
同目录旧字幕可用「重命名」把它改成同规范名字，便于播放器/影视刮削统一识别。

## 接管飞牛影视（fnOS Video）的字幕能力

飞牛影视等播放器会自动加载与视频同目录、同名的外挂字幕（影片名.zh.srt 等）。
本工具把中文字幕以规范名写回影片所在目录，即等于“接管”了影视的字幕供给：
在影视里播放同一影片时，播放器会直接识别到我们下载的字幕，无需改动影视本身。
另外后端暴露 HTTP API（见下），可被其它服务调用，做“搜索→下载→落盘”一体化。

## API 一览（供二次开发/集成）

- GET  /api/health
- GET  /api/config  /  POST /api/config
- POST /api/proxy/test
- GET  /api/roots
- GET  /api/browse?path=
- POST /api/scan  { path, onlyMissing }
- POST /api/search  { query, dir, base } → 两种番号写法结果合并
- POST /api/detail  { href } → 语言列表
- POST /api/download  { dir, base, href, tag, onExisting }
- POST /api/rename-existing  { dir, base, file }
- GET  /api/history
- GET  /api/subtitle/preview?path=

## 常见问题

- 搜索无结果 / 报 BLOCKED：SubtitleCat 有 Cloudflare 防护，请在「代理设置」配置可用代理后重试。
- 目录看不到影片 / 提示“尚未授权任何目录”：到「飞牛应用中心 → 字幕助手 → 设置 → 授权目录」添加影片文件夹并保存，然后回到应用点「刷新」。

## 授权目录（v1.0.2 起）

应用默认以专用包用户运行，不能读取用户任意目录，必须由用户显式授权：

1. 打开「飞牛应用中心 → 字幕助手 → 设置（或“更多”）→ 授权目录」；
2. 添加影片根目录（可添加多个，如 /vol1/1000/影视、/vol2/media）；
3. 保存后重新打开应用，点右上「刷新」，顶部会出现已授权的目录按钮。

实现说明：manifest 的 `disable_authorization_path = false` 才会显示授权目录入口；授权结果由系统通过 `TRIM_DATA_ACCESSIBLE_PATHS`（多个用 `:` 分隔）传给应用。后端只允许访问「授权目录 + data-share 共享目录」，越界请求返回 403。

## 上架 FnDepot（第三方应用商店）

FnDepot 是社区外部源商店，收录方式是在一份 `fnpack.json`（V2 源）里登记你的应用，用户添加该源即可看到并安装：

1. 本仓库根目录已放好 `fnpack.json`（模板另存 [deploy/fnpack.json](deploy/fnpack.json)），可直接把仓库地址 `https://github.com/lqyiwwx/feiniu-subtitles-tool` 作为 FnDepot 源添加；也可另建独立源仓库。
2. 把 `subtitlecat.fpk` 上传到 GitHub Releases（例如 tag `v1.0.2`，资产名 `subtitlecat.fpk`），并把 `releases.<版本>.packages.x86.download_url` 指向上面的直链（GitHub Releases / 自有 CDN）。
3. 准备 256×256 图标与 2–3 张界面截图（`icon_url`、`previews`）。
4. 提交收录：到 https://github.com/EWEDLCM/FnDepot 提 Issue/PR，附上源地址与 `apps.subtitlecat` 条目；或直接把自己的源仓库地址给用户，在 FnDepot「添加源」里填 GitHub 仓库根地址即可（根目录必须有 `fnpack.json`）。
5. 注意：FnDepot 只做格式聚合，不对代码/安全性背书；`appname` 必须与 manifest 一致（本应用为 `subtitlecat`），版本号需与 fpk 内 manifest 一致。

## 接管飞牛影视字幕的思路

飞牛影视会读取同目录同名的外挂字幕（如 `示例影片.zh.srt`），并提供“自动下载字幕”（仅在没有内嵌字幕轨时触发，语言/片长/版本不保证）。因此最小侵入的“接管”是把正确的中文字幕提前放到影片旁：

1. 授权影视媒体库根目录（见上），定时/监听扫描新增影片；
2. 用 ffprobe 检测内嵌字幕，已有中文轨则跳过；
3. 按“番号/片名 + 分辨率 + release group”匹配下载，校验片长差 < 2s；
4. 以 `影片名.zh.srt`（可加 `.zh.en.srt` 双语、`.zh.forced.srt`）写回同目录，旧字幕按规则重命名备份；
5. 写本地 history 索引，Web 界面显示“已下载/已存在/缺失”；
6. 影视端无需改动，播放时即出现中文字幕；如需立即刷新，可在影视里重新扫描媒体库。
- 下载非中文：在结果里点「语言」选具体语言；「下载中文」始终优先 zh-CN/zh。
