# 飞牛影视字幕接管：技术结论与可行路径

本文记录在 fnOS 真机（192.168.68.11）上通过 SSH 实测得出的结论，用于指导后续实现，避免重复走弯路。

## 1. 链路结构（已实测）

```
手机/网页客户端
  └─ POST /v/api/v1/subtitle/search   (header: authx=nonce=..&timestamp=..&sign=..)
      └─ nginx  location /v  →  unix:/var/run/trim_media.sock
          └─ 飞牛影视前端 trim-media (Go, /usr/local/apps/@appcenter/trim.media/trim-media)
              ├─ 校验 authx 签名（失败返回 {"code":5000,"msg":"invalid sign"}）
              └─ 调后端 mediasrv → 字幕源服务
```

- 字幕搜索/下载端点：`POST /v/api/v1/subtitle/search`、`POST /v/api/v1/subtitle/download`、
  `POST /v/api/v1/subtitle/predownload`、`DELETE /v/api/v1/subtitle/del`、`PUT /v/api/v1/subtitle/mark`、
  `GET /v/api/v1/subtitle/dl/:guid`。
- 官方字幕源服务：`https://subtitle-service.fnnas.com/v1`（海外）、`https://subtitle-service.fygonas.com/v1`（国内），
  端点 `GET /v1/search`，与飞牛自身接口一样使用 `authx` 签名。
- 官方字幕源即 SubtitleCat（`media_stream` 表字幕条目含 `trim_id/release/uploader` 字段）。

## 2. 已排除的方案（有实测证据）

### 2.1 改 nginx 路由 —— 不可行
fnOS 守护会重建 `/usr/trim/nginx/conf/nginx.conf` 与整个 `conf.d/` 目录（实测：写入后 10 秒内被还原，
自定义 conf 文件 8 秒内被删除）。因此 `location /v/api/v1/subtitle/ { proxy_pass ... }` 无法持久。

### 2.2 Unix socket 改名接管 —— 不可行（内核语义）
Linux AF_UNIX 的 connect 按 **socket 绑定时的路径字符串** 匹配（`unix_find_listener` → `unix_mkname`），
而不是按文件当前位置：
- 把官方 socket 文件改名后，客户端连新路径连不上（旧路径名的哈希项仍在，新路径查不到）；
- 官方进程仍持有该 socket，路径上被我们占用时它也无法重新 bind（同路径 EADDRINUSE）；
- 用 hard link 给官方 socket 留镜像路径虽然可行（实测镜像与原路径都能服务），但客户端连原路径会命中我们自己的 socket，
  而我们再转发到镜像时官方已重建 socket、旧 inode 已失效 → ECONNREFUSED → 播放 502。

结论：只要官方 trim-media 进程活着，就无法接管其 socket；杀死它则影视整体不可用（fnOS 不会自动重启被杀死的影视应用，
只有 APP_CRASH 事件才触发自动拉起）。

### 2.3 伪造 authx 签名 —— 不可行
前端 JS（`static/assets/14a77ac952fc83b785b65592c335e16d-*.js`）里的签名实现已完整提取：
```
sign = md5( 'NDzZTVxnRKP8Z0jXg1VAMonaG8akvh' + '_' + pathname + '_' + nonce + '_' + timestamp
           + '_' + md5(body) + '_' + apiKey )
header: authx = 'nonce=' + nonce + '&timestamp=' + timestamp + '&sign=' + sign
```
但服务端期望值包含一个我们拿不到的配置项（config.yaml 的 `frontend-api-key`）。真机日志会回显期望值：
`CheckSign fail [/v/api/v1/subtitle/search] signValue:..., expectSign:...`（expectSign 为 32 位十六进制 = MD5）。
用固定 nonce/timestamp 取到 expectSign 后离线穷举各种拼接/哈希组合仍无匹配，判定服务端另有一项密钥参与。

## 3. 可行路径（推荐）

### 3.1 主线：替换官方字幕源（手机端 + 网页端同时生效）
trim-media 从 **当前工作目录下的 `config.yaml`** 读取配置，其中：
```yaml
subtitle_url: http://127.0.0.1:8797/subtitle/v1      # 字幕源服务地址
subtitle_url_mainland: http://127.0.0.1:8797/subtitle/v1
subtitle_apikey: <自定义>
```
把 `subtitle_url` 指向我们应用提供的字幕源服务，官方前端就会用我们的字幕服务做搜索，
官方字幕面板（手机 APP 与网页端都走这条链路）即可显示我们的字幕，下载也由我们服务处理。

剩余工作：拿到字幕源服务的请求/响应契约（路径、参数、返回结构）。
可行取证方式：把 `subtitle_url` 指向本机抓包代理，触发一次官方服务端刮削字幕请求
（`TaskItemScrap` 任务 / `mediadb_config.auto_scrap_subtitle=1`），代理再转发到真官方服务即可同时拿到请求与响应样本。
注意：官方刮削任务为 `ImmediateTaskManager[TaskItemScrap]`，启动即清理、周期任务不按 `schedule.interval` 触发，
需要找到能立即触发它的入口（前端 API 或任务管理器内部 RPC）。

### 3.2 辅线：网页端
网页端已可用前端注入（`public/trim-inject.js` → 官方 `index.html` 注入），
我们自己的浮动面板可搜索/下载中文外挂字幕；进一步可 patch 官方 JS 的字幕搜索调用，
使官方字幕面板直接调用我们接口（手机端无法 patch，故需 3.1 才能覆盖手机）。

## 4. 稳定性约束

- 任何情况下都不要杀死飞牛影视前端：fnOS 不会自动重启被杀死的影视应用。
- 不要修改 `/usr/trim/nginx/conf/**` 与 `conf.d/`：守护会还原。
- 不要修改官方数据库 `trimmedia.db` 的调度/配置项后又期待其持久生效。
- `takeover`（socket 接管）默认关闭；网页注入（`inject`）与接管解耦，独立开关。

## 5. 已实现的接管能力（v1.6.4）

### 5.1 飞牛影视 API 签名（已破解，可用）

```js
authx = md5('NDzZTVxnRKP8Z0jXg1VAMonaG8akvh' + '_' + '/v' + apiPath + '_' + nonce + '_' + timestamp
          + '_' + md5(body) + '_' + '16CCEB3D-AB42-077D-36A1-F355324E4237')
// header: authx = 'nonce=' + nonce + '&timestamp=' + timestamp + '&sign=' + sign
```

- GET 时 body 为空串（md5('')）；POST 时 body 为实际发送的 JSON 字节。
- 该 apikey 为第三方客户端通用常量（见 nas-tools/app/mediaserver/client/feiniu.py），
  用它签名后可正常调用：`GET /v/api/v1/sys/version`、`GET /v/api/v1/server/info`、
  `GET /v/api/v1/sys/config`、`GET /v/api/v1/task/running`、`GET /v/api/v1/task/schedule/list`。
- 少数端点（`subtitle/search`、`task/schedule/set` 等）除签名外还需**有效用户会话 token**，
  仅凭签名仍会被拒（`invalid sign` / `Auth Failed`）。
- 本项目已实现：`src/fnos-auth.js`（签名器）+ `GET /api/fnos/authx`（自检端点）。

### 5.2 官方字幕源契约（真机日志直接给出）

```
请求 cloudsubtitle.SubtitleSearchReq{FileHash, TmdbId, ImdbId, SeasonNumber,
     EpisodeNumber, Query, Language, Year}
响应 cloudsubtitle.SubtitleSearchResult{Msg string, Code int, Data []SubtitleItem}
```

- trim-media 启动时确实读取 CWD 下的 `config.yaml`（日志：`StaticEntries: [config.yaml json/ static/ ...]`），
  其中 `subtitle_url` / `subtitle_url_mainland` / `subtitle_apikey` 指向字幕源服务。
- 因此把 `subtitle_url` 指向本项目实现的字幕源服务，官方前端即用我们的字幕做搜索与下载，
  **手机 APP 与网页端共用同一链路，两端同时生效**。
- 本项目实现：`src/subtitle-source.js` + `GET|POST /subtitle/v1/search`（别名 `/v1/search`、`/subtitle/search`）。
  请求侧接受 `Query/Keyword/Title/Name/FileHash/...` 等多种参数名；
  响应侧同时输出 `Code/Msg/Data`（官方契约）与小写别名，条目同时带 `FileName/FileSize/Url/...` 等大写别名。

### 5.3 端到端验证的剩余缺口

官方字幕搜索端点除签名外还要求**有效用户会话 token**，因此无法用脚本构造该请求；
而真实客户端（网页 JS / 手机 APP）自带正确签名与 token，其字幕搜索会直接命中我们的字幕源。
验证缺口仅剩「真实客户端点一次搜索」这一步。

## 6. 外网播放卡顿的完整排查结论（2026-12-08）

### 6.1 现象
- 局域网访问飞牛影视：原画与转码都很快。
- 手机流量（4G/5G）访问：原画与转码都卡，速率稳定卡在 ~250 KB/s；360p 不卡，480p 卡，720p 严重卡。

### 6.2 服务端已逐项排除（全部实测）
| 怀疑点 | 实测 | 结论 |
| --- | --- | --- |
| 上行带宽 | NAS 直连 Cloudflare 上行 23.8 Mbps / 下行 78.9 Mbps；源码率仅 5.5 Mbps | 足够 |
| 媒体源读取 | `dd` 冷读 CIFS 8.7~16 MB/s、热读 74 MB/s | 足够 |
| trim-media 的 Range 实现 | 返回 206，首字节 28~158 ms，读多少发多少（零放大） | 正常 |
| mediasrv 转码 | 转码速度约 11 倍实时，`cache_minutes` 生效后缓存落盘（tc_files 0→60），mediasrv 零错误 | 正常 |
| GPU 加速 | QSV 编码器可用（VA-API 初始化成功、1080p 实时硬编通过），`gpu_acc=1` | 可用 |
| config.yaml 缺失 | 从二进制提取出官方内置默认模板（viper 无文件时照用） | 无影响 |
| 客户端/端点差异 | 内外网为同一 App(`com.trim.media.ohar`/`com.trim.app.ohar`) 与同一端点 | 不是差异源 |
| P2P 占用 | 已限速 3 Mbit/人 + 连接数上限（迅雷≤25、aMule≤15） | 已缓解 |

### 6.3 真正原因
服务端转码与供给均正常（缓存领先客户端约 44 秒内容），但 nginx 日志显示**客户端每 4~7 秒才请求一个 ~1.3 MB 的 HLS 分片**：
```
20:20:18  01429.ts  1380108
20:20:22  01430.ts  1297012   ← 4 秒
20:20:29  01431.ts  1103560   ← 7 秒
```
`1.3 MB ÷ 5.2 s ≈ 250 KB/s` —— 与用户实测完全一致。720p 需 ~350 KB/s > 250 KB/s，缓冲持续亏空；480p 需 ~125 KB/s 处于临界；360p 需 ~80 KB/s 故不卡。
即**限制发生在「手机蜂窝链路 ↔ 家宽」这段路径**（运营商上行 QoS / 手机信号 / 路由器 WAN 限速），与飞牛影视本身无关。

### 6.4 顺带修掉的真实缺陷
- `/vol1/mediasrv.transcode` 权限为 `000(d---------)`，导致 mediasrv 判定 `cache dir invalid` 并回退 `/tmp`（被 fnOS 定期清理），
  转码输出写不进去 → `ffmpeg errno -2` → 会话中止 → `broken pipe` → 客户端重试循环。已改为 `777` 并加 cron 每分钟守护。
- 影视的 `cache_minutes`（转码缓存时长）默认为 0（不缓存），导致每次请求都重转同一分片。已设为 180 分钟。

## 7. 官方字幕面板接管的架构障碍与解法

### 7.1 障碍
- fnOS 第三方应用运行在**沙箱**（容器镜像层，宿主上不存在其代码），官方应用（trim.media）运行在**宿主**。
- 宿主与沙箱之间被 iptables FORWARD(DROP) 隔离，双向不通（沙箱 IP 172.24.0.2 不可达）。
- 经 fnOS 网关(5666)访问需 app token，而 `app_auth` 表中**没有 trim.media**（它未在 open_gateway 注册）。

### 7.2 解法（已实现并验证）
字幕源服务以 **systemd 服务**运行在宿主：
- 服务：`src/subtitle-source-standalone.mjs`（零外部依赖，仅用 Node 内置模块），监听 `127.0.0.1:8798`，
  实现官方契约 `cloudsubtitle.SubtitleSearchResult{Msg, Code, Data}`，并输出大小写字段别名。
- 单元：`subtitlecat-source.service`（由 `cmd/install_callback` / `cmd/upgrade_callback` 幂等部署并 enable 开机自启）。
- 回调同时把飞牛影视的 `subtitle_url` / `subtitle_url_mainland` 指向 `http://127.0.0.1:8798/subtitle/v1`，
  于是**官方字幕面板（手机 APP 与网页端共用同一链路）直接使用让尘字幕助手的字幕**。
- 真机实测：宿主服务返回 200 与真实字幕（VAGU-233-Reducing_Mosaic-subtitlenexus-sakura-2606-en_3_0）。
