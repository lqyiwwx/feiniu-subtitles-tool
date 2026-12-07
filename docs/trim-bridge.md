# 飞牛影视接管模块（trim-bridge）

在飞牛影视原来的位置接管字幕搜索与下载：用户仍点影视播放页的「搜索字幕 / 字幕」，结果来自让尘字幕助手，下载写入影片同目录规范字幕名 <video>.zh.srt。

## 原理

1. root 启动 src/trim-bridge.js --run（安装包 privilege 已声明 run-as=root；普通 package 权限会在 rename /var/run/trim_media.sock 时 EACCES，此时桥只记录一次错误并每 30 秒重试，不影响 Web 服务）。
2. 原子接管 /var/run/trim_media.sock：原 socket 改名 /var/run/trim_media_upstream.sock，自己监听原 socket 并全量 HTTP 透传。
3. 只拦 /v/api/v1/stream 响应：注入同目录 .srt/.ass/.vtt 为外挂字幕流（extra_file=1），播放器据此去 /v/api/v1/subtitle/dl/<guid> 取内容。
4. sc: 前缀 guid 由桥服务从本地索引返回字幕文本，其余请求透传官方。
5. 在 trim.media/static/index.html 注入 trim-inject.js，挂钩官方字幕按钮，在原位置弹出 SubtitleCat 搜索/下载框。

## 命令

- node src/trim-bridge.js --run：启动并守护 socket 接管与前端注入。
- node src/trim-bridge.js --status：查看状态。
- node src/trim-bridge.js --install：仅应用前端注入。
- node src/trim-bridge.js --remove：还原 socket 与前端文件。

## 回滚

--remove 删除自身 socket 并把上游 socket 改回原名，官方影视恢复原状；前端注入前备份 index.html.trim-orig，--remove 还原。

## 环境变量

- TRIM_MEDIA_SOCKET / TRIM_MEDIA_SOCKET_UPSTREAM：socket 路径。
- TRIM_MEDIA_STATIC：影视静态目录，自动探测 /usr/local/apps/@appcenter/trim.media/static 等。
- SC_DATA_DIR / TRIM_PKGVAR：状态、日志、字幕索引目录。
- PORT / APP_PORT：字幕助手 HTTP 服务端口，默认 8797。

## 桥接口

- GET /v/__subtitlecat/status：桥状态。
- GET /v/__subtitlecat/last：最近播放影片信息。
- GET /v/__subtitlecat/app/*：反向代理到本地字幕助手 Web 服务。
- GET /v/__subtitlecat/dl/<guid>：读取本地字幕文本。
