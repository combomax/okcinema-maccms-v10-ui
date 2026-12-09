# 时空影院 · MacCMS V10 主题

原创影视发现 UI、MacCMS V10 主题模板，以及可脱离 PHP/MySQL 运行的 Node 演示服务。目录中的影视信息为虚构示例，播放地址不提供任何真实影片内容。

## 本地运行演示

需要 Node.js 18 或更新版本。演示服务本身不依赖第三方 npm 包：

```powershell
npm start
```

可运行 `start-preview.cmd` 自动挑选空闲端口并打开浏览器；直接 `npm start` 时默认尝试 4173，占用后会自动递增。主题管理页为 `/admin.html`，其中可配置站点/API 参数、主题 JSON 配置和获得授权的 HLS/MP4/可信 iframe 播放地址。设置保存在 `data/settings.json`；可迁移的主题配置保存在 `maccms-theme/config/theme_config.json`。

运行静态检查、MacCMS 标签检查和接口逻辑测试：

```powershell
npm run check
```

## 项目结构

- `public/`：响应式演示首页、管理页和前端逻辑。
- `src/`：演示目录、MacCMS 播放字符串解析器、模板校验脚本。
- `maccms-theme/template/okcinema/`：MacCMS V10 可安装主题模板。
- `maccms-theme/config/theme_config.json`：不侵入 CMS 核心表的主题独立配置。
- `database/schema.sql`：扩展元数据、观看进度、签到记录表。
- `docker/` 与 `docker-compose.yml`：Nginx、PHP-FPM 8.2、MySQL 8、Redis 环境骨架。

## MacCMS V10 接入

1. 在 `maccms-core/` 准备好你已合法取得的 MacCMS V10 核心文件。
2. 将 `maccms-theme/template/okcinema/` 放入 MacCMS 的 `template/okcinema/`，在后台选用主题并设置首页、分类、详情、播放模板。
3. 按安装的数据库表前缀检查 `database/schema.sql`，在备份后执行；脚本不会修改 `mac_vod` 核心表。
4. 在 MacCMS 后台配置合法内容源与播放线路。模板静态资源使用 `{$maccms.path_tpl}` 前缀。
5. 运行 Docker 前，复制 `.env.example` 为 `.env` 并设置独立数据库密码。然后执行 `docker compose up -d --build`。此时应用入口为 `http://localhost:8080`。

Docker Compose 只负责提供运行依赖，不包含 MacCMS 核心安装包。先把 MacCMS 文件放入 `maccms-core/`，按官方安装流程完成数据库初始化，再启用本主题。MacCMS 不同版本及 PHP 版本的兼容性请以当前核心发行说明为准。

## 配置分层

- 站点名称、SEO 描述/关键词、静态模板路径及 API URL 通过 `GET /api/site-config` 输出在同名 `maccms` 对象内，对应 `{$maccms.site_name}`、`{$maccms.path_tpl}` 等模板变量。
- 广告开关、轮播置顶 ID、公告、默认清晰度与播放线路优先级保存在 `maccms-theme/config/theme_config.json`。
- MacCMS 自身数据库连接、管理员、采集源等基础配置仍由 MacCMS 后台负责。后台可将“数据来源”切换为 MacCMS V10 Provide API。服务端依照 MacCMS Provide 约定先请求 `ac=list` 取得分页列表和分类，再用官方 Provide 控制器支持的 `ac=videolist&ids=...` 批量取完整播放与影片字段（避免详情请求配置开启时增加点击量），转成页面使用的 `vod_*` 契约；筛选会传入 `t/year/wd` 等接口参数，并在服务端补做地区、题材和拼音匹配。需在 MacCMS 后台启用该 Provide 接口。该方式只读，不会远程改 CMS。生产主题模板仍直接由 MacCMS 标签读取本机 CMS 数据。

## 播放数据契约

演示 API `/api/catalog` 与 `/api/title/:vod_id` 输出 MacCMS 核心字段契约：`vod_id`、`type_id`、`vod_name`、`vod_sub`、`vod_en`、`vod_letter`、`vod_pic`、`vod_area`、`vod_year`、`vod_class`、`vod_douban_score`、`vod_play_from`、`vod_play_url`。前端直接解析 `vod_play_from` 和 `vod_play_url`，不要求 CMS 数据层改成自定义字段。线路用 `$$$` 分隔；每条线路的剧集用 `#` 分隔；每集使用 `集名$地址`。解析器保留线路顺序，并处理缺少分隔符的单集内容。测试数据采用 `.invalid` 示例域名，不会意外播放第三方内容。

后台可按 `vod_id` 绑定线路组、选集字符串、默认清晰度和字幕轨；兼容的扩展表字段已加入 `mac_vod_ext`。播放器支持倍速、可选 HLS 清晰度、外挂字幕、播放结束自动切换下一集，以及本机播放进度续播。通用 HLS/MP4/iframe 配置仍用于无逐片线路时的演示回退。浏览器无原生 HLS 时，首次播放 HLS 会从 jsDelivr 按需加载 hls.js 1.5.18；正式部署可改为自托管该库。首页页脚提供 `/videotest.html` 播放器兼容性测试页，可检查浏览器编码能力，并用本地视频或授权 URL 做实际播放诊断。跨域、签名过期、来源方防盗链和播放许可均由媒体源及服务器配置决定。

## 批量导入 TMDB 元数据

批量导入脚本会通过 TMDB Discover API 采集中文地区可用的电影、剧集、真人秀和日语动画数据（目标 160 条），将海报图片路径转换为 TMDB 图片 CDN URL，并保存年份、地区、题材、评分、热度、拼音与首字母到 `data/imported-catalog.json`。获取 TMDB API Read Access Token 或 API Key 后，在本机终端设置 `TMDB_API_KEY` 环境变量，再运行：

```powershell
$env:TMDB_API_KEY = "你的 TMDB API Key"
npm install
npm run import:tmdb
npm start
```

Windows 用户也可以在项目根目录直接运行 `.\scripts\import-tmdb-secure.ps1`；它会以隐藏输入方式读取 Key，导入结束后清除当前进程环境变量。不要把 Key 提交到 Git、截图或聊天消息中。

导入时会额外读取电影/剧集的 TMDB `/videos` 列表，只把 YouTube Trailer/Teaser 生成为标准 MacCMS `官方预告片` 线路（`https://www.youtube.com/embed/{key}`）。对已有库可运行 `npm run supplement:trailers` 增量补全，不会清空目录；需要先设置同一个 `TMDB_API_KEY`。该播放线路是预告片，不是正片。后台数据源的 embed 域名默认包含 `youtube.com`、`www.youtube.com` 和 `www.youtube-nocookie.com`，HLS/MP4 处理不变。

导入脚本读取环境变量，不把密钥写入项目。中文全拼由 `pinyin-pro` 生成；当运行环境不能安装依赖时，演示仍可启动，但导入任务需要联网安装依赖和有效 TMDB Key。海报使用 TMDB 官方图片 CDN 标准路径 `https://image.tmdb.org/t/p/w500/{poster_path}`，不是 `https://tmdb.org` 根域名；CDN 可用性和图片路径不应视为永久保证。卡片加载海报失败时会隐藏坏图，保留渐变底图与影片标题。部署时如需自有图片域名，可在确认符合 TMDB 当前条款后增加下载/对象存储流程，凭证仅放在服务端环境变量。TMDB 的 `vote_average` 写入通用评分 `vod_score`；TMDB 不提供豆瓣评分，`vod_douban_score` 保持空值，需从经授权的豆瓣元数据来源填入 `mac_vod_ext`。本项目不缓存任何影片视频文件或播放流。

## 外部媒体 API 同步

后台“外部媒体 API 同步”使用 MacCMS 标准 JSON `list` 协议，请求 `api_url?ac=detail&pg=N`；今日更新附加 `h=24`，全量手动任务最多读取前 5 页。每次请求超时 10 秒、总尝试 3 次（首次加 2 次重试），翻页间隔 500 毫秒。每个数据源可配置 `category_mapping` JSON，将上游 `type_id` 映射到本地 ID（例如 `{"6":1,"13":2}`）；未映射的本地 ID 1–6 原样保留，其他 ID 跳过。影片按 NFKC 小写化后的片名（剔除空格、标点、符号）+ 年份 + 映射后的 `type_id` 去重；同名线路更新选集，已有其他线路保留。新影片分配本地 `vod_id`，不复用外部源 ID，防止不同来源 ID 冲突。入库前仅保留 `.m3u8`、`.mp4` 或数据源显式配置的精确 embed 主机名白名单地址；没有有效播放集数的影片计入“跳过”。

本地预览的源配置和影片目录分别保存在 `data/media-sources.json`、`data/imported-catalog.json`；`database/schema.sql` 中提供了含映射规则与 embed 域名白名单字段的 MySQL `media_sources` 表，便于生产数据库迁移。后台支持编辑 JSON 分类映射及逗号分隔的 embed 主机名白名单。`POST /api/media-sources`、`PUT/DELETE /api/media-sources/:id` 管理来源；`POST /api/media-sources/:id/test` 测试连接；`POST /api/media-sources/:id/sync` 接收 `{"mode":"today"}` 或 `{"mode":"first5"}` 并返回 job ID；前端轮询 `GET /api/media-sync/jobs/:jobId` 展示进度。Node 服务启动后每两小时自动同步已启用来源的最近 24 小时数据。默认拒绝 localhost、内网 IP 与本地域名作为上游 API；本机联调内部 MacCMS 时可临时设置 `MEDIA_SYNC_ALLOW_PRIVATE=true`，不要在公网环境开启。

同步仅适用于你有权访问及分发的媒体 API 与播放地址。演示 API 没有接通 MySQL，导入目录为本地 JSON；迁移生产环境时需要将 `SourceSync` 的持久化实现换成对应表的 repository，并按部署环境为管理接口加鉴权。

### 本机模拟源冒烟验收

模拟 API 和 4 秒合成 HLS 样片已经放在项目内，不访问外部片源。先在一个 PowerShell 窗口运行 `npm run mock:source-api`；另开窗口运行：

```powershell
$env:MEDIA_SYNC_ALLOW_PRIVATE = "true"
$env:DATA_DIR = Join-Path $env:TEMP "okcinema-sync-smoke"
npm start
```

打开 `/admin.html`，新增 `本机同步验收源`，API 地址填写 `http://127.0.0.1:4180/provide/vod/`，分类映射填 `{"13":2}`，embed 白名单留空，点击“同步今日更新”。预期新增 1 条、跳过 1 条；首页“热播剧集”会显示“本地同步验收剧”，打开并播放即可验证本机 HLS。该来源只提供由 ffmpeg 生成的 4 秒色彩图样片，不代表线上内容源或生产片源。测试完成后停止两个 Node 进程；该隔离目录不是项目正式数据。

## 扩展数据与会员 API

扩展表使用 `vod_id` 索引关联 MacCMS 内容，但不新增外键，也不更改核心 `mac_vod` 表。Node 演示服务现在提供独立的本地演示账号（scrypt 密码哈希、HMAC 签名 7 日 Token）、本地观看历史/收藏登录后合并、每 15 秒播放进度上报、签到日历与积分接口。演示账号写入被 Git 忽略的 `data/users.json`，仅用于本地功能验证，不是 MacCMS 生产鉴权。真实站点应在 MacCMS 会员 session/CSRF 鉴权钩子中验证用户，再将其会员 ID 映射到 `mac_user_vod_log`、`mac_user_favorite` 和 `mac_user_signin`；禁止信任浏览器请求体提供的 `user_id`。已有接口：`POST /api/user/reg`、`POST /api/user/login`、`GET /api/user/index`、`POST /api/user/sync`、`POST /api/user/progress`、`GET/POST /api/user/signin`。

- `GET /api/member/history`：读取当前登录会员的最近观看记录。
- `PUT /api/member/history`：按 `vod_id + nid` 新增或更新 `progress_sec`。
- `POST /api/member/signin`：服务端按会员会话与站点时区写入当日签到；重复签到返回已签到状态。
- `GET /api/member/signin/status`：返回今日签到状态、连续天数与积分。

MacCMS 生产环境接入仍需在当前版本的会员鉴权钩子中验证 session/CSRF；演示账号不能用于生产部署。

## 当前边界

本工作区原先没有项目源码，并且当前环境没有 PHP、Composer 或 MacCMS 核心文件。因此这里交付了可实际运行的前端/Node 演示服务、模板与部署骨架；真实 MacCMS 后台安装、数据库连接及 PHP 模板渲染需要有核心文件的 PHP/MySQL 环境完成。不会内置第三方盗版视频资源或来源。
