# 让尘字幕助手

> 飞牛 fnOS 原生应用 · 基于 SubtitleCat 的中文字幕搜索与自动下载

让尘字幕助手帮你把「找中文字幕」这件事变成一次点击：扫描影片目录、看清哪些片缺字幕、按番号一键搜索并下载简体中文外挂字幕，自动按播放器能识别的规范名写回影片旁边，飞牛影视打开即用。

## 它解决什么问题

- 影片散落在多个目录，不知道哪些还没中文字幕
- 番号有 `JUQ-519`、`JUQ519` 两种写法，手动搜总漏
- 下载回来的字幕文件名乱七八糟，播放器不认
- 旧字幕和新字幕混在一起，不知道下过哪个

## 核心功能

| 功能 | 说明 |
| --- | --- |
| 缺字幕扫描 | 递归扫描影片目录，标注「已有中文 / 有字幕无中文 / 无字幕」，一键筛出缺口 |
| 番号双写法搜索 | 输入 `juq-519` 自动同时搜索 `juq-519` 与 `juq519`，结果合并成一个列表供选择 |
| 中文优先 | 详情页列出全部可用语言，默认下载简体中文（zh-CN / zh） |
| 规范命名 | 下载后按 `<影片名>.zh.srt` 写回影片同目录，旧字幕可一键重命名备份 |
| 下载索引 | 本地记录下载历史，列表直接显示「已下载过」，避免重复下载 |
| 代理支持 | HTTP / HTTPS / SOCKS4 / SOCKS5，可填账号密码，内置「测试代理」检测连通性 |
| 飞牛原生 | 原生应用安装方式，使用飞牛「授权目录」选择影片文件夹，不越权读取其它文件 |

### v1.2.0 排序交互与下载上限

- 分页列表统一改为点击表头列排序：影片列表支持按名称/字幕状态，日志支持按时间/影片/字幕文件；同列再点切换升降序。
- 「只看缺中文字幕」移到影片列表，作为扫描后的筛选条件；开始扫描时无需预先设置。
- 开始扫描、定时扫描、实时检测默认每部影片最多下载 10 个字幕，按影片分别计数，不再全局提前停止。
- 筛选影片输入框保留，移除旁边独立的排序下拉和升序按钮。
- 搜索结果默认按字幕名称升序排列。

### v1.1.9 手机端缓存与路径修复

- 修复飞牛 App/统一网关方式访问时一直读到旧前端的问题：入口 HTML 设置 no-store，并在脚本/样式链接上附加版本号。
- 兼容 `/app/subtitlecat`、`/app/subtitlecat/` 与根路径，避免无尾斜杠导致 `app.js`/`style.css` 被解析到错误路径。
- 手机公网无法访问属于飞牛远程访问/公网应用开放范围设置；局域网与飞牛 App 内访问使用新版入口修复。

### v1.1.8 设置页整理

- 设置页把「定时扫描」和「实时检测新增影片」拆成两个子标签，切换才显示，不再一屏堆叠。
- 明确「最多下载」含义：本轮自动下载的字幕个数上限，达到后停止本轮下载；策略为「下载量最多/👍且最多」时一部影片通常只下载 1 个。
- 实时检测新增自动下载开关独立可关；手动扫描页新增本轮下载上限输入。

### v1.1.7 语言展示与日志分页

- 语言选择卡片只保留「语言简称 + 解释」：中文简体/繁体显示为绿色，英文显示为蓝色，不再叠加额外的中文/英文标签。
- 原「下载记录」更名为「日志」，日志页内分「下载日志」与「扫描日志」两个子标签，切换才显示，不再同屏堆叠。

### v1.1.6 搜索结果分页修正

- 修复搜索结果分页按钮点击无响应与切换影片后页码未重置的问题。

### v1.1.5 分页/排序/监控模式

- 影片列表与下载记录列表分页显示（每页 20 条），支持按影片名称、字幕状态、时间、字幕文件排序与升降序切换；搜索结果也分页（每页 10 条）。
- 实时检测新增影片支持两种监控模式：性能模式（原生文件系统监听，响应及时，需系统原生目录）与兼容模式（每 30 秒检查文件树，群晖/SMB/NFS 等远程挂载适用）；原生监听不可用时自动降级兼容模式。
- 定时扫描与实时检测各自独立保存扫描目录（可多选），配置变更后立即重置监控快照。

### v1.1.4 目录/语言/手机端修复

- 修复刷新页面后目录加载失败：`Cannot read properties of undefined (reading 'schedule')`，页头版本与代理状态不再卡在检测中/未设置。
- 手机旧版 WebView 兼容：前端初始化改为 ES5 写法，不再依赖 Promise.allSettled，任一接口失败不影响其他功能。
- 语言选择按钮缩小：每张卡片显示语言简称+中文说明，中文/英文标签高亮，未知语言标注「未知」；展开显示 ▲、收起显示 ▼。
- 设置页拆分为「定时扫描」与「实时检测新增影片」两套独立开关，扫描/检测目录均可多选且必须自行选择，不设默认目录；手机端表单单列显示。

### v1.1.3 扫描与下载策略升级

- 扫描按钮按状态切换：未扫描显示「开始扫描」，扫描中可暂停/停止，暂停后可继续/停止，扫描完成显示「重新扫描」。
- 开始扫描前可选自动下载策略：不自动下载、下载全部字幕、下载下载量最多的字幕、下载带 👍 好评且下载量最多的字幕。
- 影片名称由长按复制改为单击复制从 `/volxx` 开始的绝对路径。
- 重命名规范名或下载字幕遇到同名文件时，自动按 `<影片>.zh.1.srt`、`<影片>.zh.2.srt` 顺延编号，兼容 Plex/Emby/Jellyfin/VLC 外挂字幕读取。
- 定时扫描新增「实时检测新增影片并自动下载」模式，支持多个扫描目录与三种自动下载策略；新增影片自动按策略下载并写日志。
- 搜索结果语言选择改为每行下拉：点一下展开语言、再点收起；语言说明只显示一个中文标签。
- 精品加星/取消加星不再重新搜索，列表即时更新。
- 核实 SKMJ-288 搜索页 165KB 是站点显示口径，实际下载 151742 字节（约 148KB），两者为同一文件，非 bug。

### v1.1.2 字幕体验改进

- 搜索结果：字幕名称直接链接 SubtitleCat 原页；已下载行显示下载时间与本地文件名；展示 👍/👎 好评差评；不再显示多余番号小字。
- 语言选择改为平铺网格，显示语言简称+中文说明（en 英文、zh-cn 中文简体、zh-tw 中文繁体等），点语言卡片即下载该语言。
- 修复已下载数量翻倍：同一条下载记录只计一次，不再把 sourceHref/sourceUrl 重复统计。
- 字幕列表：字幕名称改为原搜索结果超链接，链接颜色更清晰；本地字幕与线上已下载记录按文件合并，显示大小、下载时间、中文/手动/定时/本地标签。
- 精品字幕：搜索结果与字幕列表中，已下载字幕可点击 ☆/★ 加星；加星会把字幕文件重命名为 `<影片>.★.<语言>.srt`，便于识别优质字幕。

### v1.1.1 面板改进

- 影片名称列只显示 video 文件名；在手机或电脑上长按影片名即复制从 `/volxx` 开始的绝对路径，并弹窗提示。
- 扫描目录选中后使用绿色高亮，不再弹 toast 打断操作。
- 手机端加载版本、代理、扫描目录改为并发与超时保护，修复一直显示「检测中 / 未设置 / 路径不显示」。
- 操作列只保留「搜索字幕」；字幕状态本身可点击打开字幕列表。
- 下载成功后即时重算该影片字幕状态并刷新列表，不必重新扫描。
- 字幕列表按一行一条展示：本地字幕与已下载线上记录按文件名合并，显示大小与下载时间，并保留 SubtitleCat 原页链接与重命名。
- 安装向导支持填写首次扫描目录，多个目录用英文分号分隔，保存后重启仍生效。

## 快速开始

1. **安装**：应用中心手动安装 `subtitlecat.fpk`，或从 FnDepot 源在线安装；安装时按 manifest 自动安装依赖 `nodejs_v24:trim.media`（Node 24 + 飞牛影视）。
2. **首次扫描目录**：安装向导可填 `/vol1/1000/影片` 等绝对路径；多个目录用英文分号 `;` 分隔。此目录会写入配置，重启应用仍生效，之后也可在面板里重新选择。
3. **授权目录**：应用中心 → 让尘字幕助手 → 设置 → **授权目录** → 添加影片根目录（可多个）。
4. **打开应用**：桌面图标启动，默认端口 `8797`，浏览器访问 `http://<NAS-IP>:8797`。
5. **扫描**：选中已授权目录（绿色高亮）→ 点「开始收集此目录」，得到影片与字幕状态列表。
6. **下载**：对目标影片点「搜字幕」→ 选结果和语言 → 下载，字幕自动落到影片目录；下载状态与字幕列表即时更新。

## 授权目录（重要）

应用以专用包用户运行，默认只能读取自己目录内的文件，影片目录必须由你显式授权：

1. 应用中心 → 让尘字幕助手 → 设置（或「更多」）→ 授权目录；
2. 添加影片根目录，例如 `/vol1/1000/影视`、`/vol2/media`；
3. 保存后回到应用点「刷新」，顶部出现目录按钮即可浏览。

实现上，系统把授权结果通过 `TRIM_DATA_ACCESSIBLE_PATHS`（多个用 `:` 分隔）传给应用；后端只允许访问「授权目录 + data-share 共享目录」，越界请求返回 403。

## 字幕命名规范

下载后写入影片同目录，命名与视频主体一致，播放器/飞牛影视可直接识别：

~~~
影片名.mkv
影片名.zh.srt          # 简体中文
影片名.zh-CN.srt       # 简体中文（部分播放器）
影片名.zh.en.srt       # 中英双语（可选）
影片名.zh.forced.srt   # 强制字幕（可选）
~~~

规则：同主体名 + 语言标签；已有旧字幕可选择重命名保留，不覆盖非本工具生成的文件。

## 代理设置

设置页可选择代理类型并填写地址、端口、账号、密码：

- `http` / `https`：常见 HTTP 代理
- `socks4` / `socks5`：SOCKS 代理（支持用户名密码）

点「测试代理」会先取出口 IP，再检测 SubtitleCat 是否可达；失败时给出具体错误，便于排查。

## 目录结构

~~~
subtitlecat-fnos/
  package.json           后端依赖与脚本
  src/                   Node 后端
    server.js            Express 服务（API + 静态页面）
    config.js            配置读写（代理 / 请求参数 / devRoots）
    history.js           下载历史（downloads.jsonl）
    naming.js            番号变体、语言识别、规范命名、SRT 归一化
    scan.js              递归扫描影片与同名字幕
    neta.js              代理 Agent、限速、重试、代理测试
    subtitlecat.js       SubtitleCat 搜索 / 详情 / 下载解析
  public/                前端（index.html / style.css / app.js）
  scripts/build-fpk.mjs  组装 app/server 并调用 fnpack 打包
  scripts/fetch-fnpack.mjs 下载 Linux 版 fnpack 打包工具
  subtitlecat/           fnOS 应用骨架（manifest / cmd / config / ui）
~~~

从 v1.0.7 起，安装包不再内置 Node 运行时：`manifest` 声明 `install_dep_apps=nodejs_v24:trim.media`，由飞牛系统安装 Node 24 LTS 运行时；`cmd/main` 启动前 `export PATH=/var/apps/nodejs_v24/target/bin:$PATH`。包体从约 45MB 降到约 3.4MB，与其他 Node 飞牛应用（如 FnSmartZIP）机制一致。

## 开发与构建

~~~bash
npm install --omit=dev
node scripts/fetch-fnpack.mjs   # Linux/macOS 下载打包工具；本地 CI 自动完成
npm start                       # 本地开发（需本机 Node 18+），默认 http://127.0.0.1:8797
npm run build                   # 生成 subtitlecat/subtitlecat.fpk
~~~

npm run build 会优先使用 `FNPACK` 环境变量，其次是 PATH 中的 `fnpack`，最后是仓库内 `tools/fnpack`。

## GitHub Actions 自动构建

已内置 `.github/workflows/build.yml`，GitHub Actions 在 Ubuntu 上自行编译，无需上传本地 fnpack.exe：

- 触发方式：推送 `v*` 标签（例如 `v1.0.7`），或在 Actions 页面手动运行「构建 fnOS 安装包」并填写版本号；留空则使用 `package.json` 中的版本；
- 流程：安装 Node 24 → `npm install --omit=dev` → `scripts/sync-version.mjs` 按版本同步 package.json / manifest / fnpack.json → `scripts/fetch-fnpack.mjs` 从 fnnas-apps/fnpack 下载 Linux 版 fnpack → `npm run build` 打包；
- 产物：自动创建/更新对应 `v<版本>` Release，上传 `subtitlecat.fpk` 与 `subtitlecat.fpk.sha256`，并写入大小与源码提交信息；
- 本地 Windows 不受影响：仍可用 `set FNPACK=D:\lrc\tmp\uploads\fnpack.exe` 指定本地打包工具。

发布新版本示例：

~~~bash
git tag v1.0.7
git push origin v1.0.7
~~~

开发时可用 `SC_DATA_DIR`、`SC_CONFIG_DIR` 指定数据与配置目录；`PORT` 指定端口。

## HTTP API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查与版本 |
| GET/POST | `/api/config` | 读取 / 保存配置（含代理） |
| POST | `/api/proxy/test` | 测试代理连通性 |
| GET | `/api/roots` | 当前授权可访问的根目录 |
| GET | `/api/browse?path=` | 浏览目录（返回子目录与影片字幕状态） |
| POST | `/api/scan` | 兼容旧版：扫描目录，参数 `{ path, onlyMissing }` |
| POST | `/api/scan/start` | 开始扫描，结果写入 `scan-cache.json` |
| POST | `/api/scan/pause` / `/api/scan/resume` / `/api/scan/stop` | 三态扫描控制 |
| GET | `/api/scan/status` | 扫描任务状态 |
| GET | `/api/scan/result` | 读取扫描结果，并即时重算字幕状态 |
| GET | `/api/subtitles?dir=&base=` | 某影片本地字幕与线上已下载记录，供字幕列表合并展示 |
| GET | `/api/autolog` | 定时扫描与自动下载日志 |
| POST | `/api/search` | 搜索字幕，参数 `{ query, dir, base }`，返回双写法合并结果 |
| POST | `/api/detail` | 读取某条结果的语言列表 |
| POST | `/api/download` | 下载并落盘，参数 `{ dir, base, href, tag, onExisting }` |
| POST | `/api/rename-existing` | 重命名已有字幕 |
| GET | `/api/history` | 下载历史 |
| GET | `/api/subtitle/preview?path=` | 预览字幕内容 |

## 在 FnDepot 在线安装 / 更新（国内可用源）

FnDepot 官方文档支持 **JSON 直链** 与 GitHub 仓库地址。国内网络下请优先用下面这个直链；它绕过 `raw.githubusercontent.com` 的边缘缓存，能即时拿到最新 `fnpack.json`（含 1.0.3～1.1.2 的真实 sha256/size）：

~~~
https://gh-proxy.com/https://github.com/lqyiwwx/feiniu-subtitles-tool/raw/refs/heads/main/fnpack.json
~~~

备用直链：

~~~
https://ghfast.top/https://raw.githubusercontent.com/lqyiwwx/feiniu-subtitles-tool/main/fnpack.json
~~~

如果之前添加的是旧 raw 缓存链接，请删除旧源后重新添加上面的新直链并同步，否则商店可能看不到 1.1.0/1.1.1/1.1.2 元数据。

操作步骤：

1. 飞牛 NAS 安装 FnDepot 客户端（v0.8.36，fnOS 1.2.0401+）：应用中心手动安装 `fndepot_v0.8.36.fpk`（SHA-256 `b4704b8ade8ddc442435f61504dd03f9c8e4c28cb3b36d9e84edfa379e06c2c9`）；
2. 打开 FnDepot → 应用源 → 添加源 → 填入上面的 JSON 直链；
3. 源列表中搜索「让尘字幕助手」→ 安装；后续此源更新版本后，在应用内点更新即可在线升级；
4. 若首次添加提示拉取失败，换备用直链重试，或在 NAS 上先给 FnDepot 配置网络代理。

说明：源 JSON 内的图标走 jsdelivr CDN、FPK 下载走 gh-proxy 镜像，均为国内可达地址；版本号与 GitHub Release 同步（CI 自动构建发布）。仓库地址 `https://github.com/lqyiwwx/feiniu-subtitles-tool` 在无网络限制的环境也可作为源添加。

## v1.0.4 原位置接管飞牛影视（实验性）

v1.0.4 在 v1.0.3 的“提前写同名外挂字幕”基础上，增加可逆的实时接管层：在飞牛影视原来的「搜索字幕 / 字幕」按钮位置打开让尘字幕助手的搜索框，选择后由本应用下载并写回影片目录，同时通过 socket 转发把外挂字幕注入影视的字幕流列表。核心实现见 docs/trim-bridge.md。

使用前提：

- 应用需以 root 权限安装/运行，才能接管影视的 Unix Socket 与写入前端静态文件；安装包 privilege 已声明 run-as=root。普通 package 权限只会启用 v1.0.3 的“同目录外挂字幕”接管方式，且桥每 30 秒才记录一次权限错误，不会持续刷屏。
- manifest 已声明 install_dep_apps = nodejs_v24:trim.media，请先确保飞牛影视已安装，再安装本应用。
- 接管层会自动备份影视 index.html（index.html.trim-orig），卸载或执行 node src/trim-bridge.js --remove 可完整还原，影视行为恢复原样。

工作方式：

1. 启动后以原子改名方式接管 /var/run/trim_media.sock，原 socket 备份为 /var/run/trim_media_upstream.sock；
2. 全程透传影视与后端的通信，仅在 /v/api/v1/stream 响应里追加本应用写入的同目录 .srt/.ass/.vtt 外挂字幕流；
3. 字幕内容由 /v/api/v1/subtitle/dl/sc%3A... 从本地索引直接返回，无需改动影视数据库；
4. 前端注入脚本挂钩影视播放页的「字幕 / 搜索字幕」按钮，在原位置弹出本应用的搜索下载框（默认查询当前影片番号，结果含中文标签），下载走本应用 API；
5. 守护进程每 2 秒检查 socket 接管状态，每 60 秒检查前端注入，中断后自动恢复。

查看状态与回滚：

~~~bash
node src/trim-bridge.js --status    # 查看 socket、前端注入与最近影片
node src/trim-bridge.js --install   # 仅重新应用前端注入
node src/trim-bridge.js --remove    # 还原影视 socket 与 index.html
~~~

## 接管飞牛影视字幕

飞牛影视读取同目录同名的外挂字幕，其自带「自动下载字幕」只在没有内嵌字幕轨时触发，语言和版本无法保证。让尘字幕助手的做法是提前把正确的中文字幕放到影片旁边：

1. 授权影视媒体库根目录；
2. 扫描或定时巡检新增影片，用 `ffprobe` 跳过已有中文字幕轨的影片；
3. 按番号 + 分辨率 + release group 匹配，比对时长后下载；
4. 以规范名写回，飞牛影视播放时自动出现中文字幕；
5. 需要立即生效时，在影视里「重新扫描媒体库」。

这样不改动影视本身，却能稳定接管中文字幕供给。

## 常见问题

- **看不到影片 / 提示尚未授权**：到应用设置里授权影片目录，保存后回应用点「刷新」。
- **搜索无结果或提示 BLOCKED**：SubtitleCat 有 Cloudflare 防护，配置可用代理后重试。
- **下载的不是中文**：在结果里点「语言」手动选择；「下载中文」始终优先 zh-CN / zh。
- **影视里没出现字幕**：确认字幕与视频同目录且主体名一致；必要时在影视中重新扫描媒体库。
- **FnDepot 里点「直接更新」是否有风险**：商店安装的 App 可以覆盖更新；应用数据与配置在 `/vol1/@appdata/subtitlecat`，覆盖安装会保留 `config.json`、`downloads.jsonl`、`scan-cache.json`。但同一版本 FPK 不可变，源里的 `sha256/size` 必须与 Release 完全一致，否则 FnDepot 会校验失败。升级前仍建议备份数据目录。
- **手动/CLI 安装后没有更新按钮**：这是 FnDepot issue #53 的设计限制（非商店来源不进入可更新列表）。若当前是通过 CLI/手动 FPK 安装，请先卸载，再从 FnDepot 源重新安装；配置与历史会从应用数据目录恢复。

## 安全与隐私

- 只访问你授权的目录，不扫描整盘、不读取无关文件；
- 配置与下载历史保存在应用数据目录，不上传第三方；
- 仅从你配置的字幕来源获取字幕，请确保来源与内容的使用符合你的实际需求。
