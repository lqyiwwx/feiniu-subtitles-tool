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
- 目录看不到影片：确认影片目录在飞牛授权给本应用的共享目录内（config/resource 的 data-share）。
- 下载非中文：在结果里点「语言」选具体语言；「下载中文」始终优先 zh-CN/zh。
