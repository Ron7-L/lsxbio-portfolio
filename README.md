# LSXBIO 自然风光摄影站

## 拉取最新版并部署后台

[查看最新正式版](https://github.com/Ron7-L/lsxbio-portfolio/releases/latest) · [v2.1.0 升级说明](https://github.com/Ron7-L/lsxbio-portfolio/blob/v2.1.0/docs/upgrade-v2.1.md) · [首次部署到新主机](#首次部署到新主机)

目标主机是正在运行后台、保存原片和数据库的电脑。本机是日常开发电脑。已有后台请在目标主机原目录拉取代码。数据库、原片和密钥继续使用目标主机现有的文件。无需重新克隆，也不要用本机图库覆盖目标主机。主站由 Cloudflare 独立提供，升级后台无需点击「发布到主站」。

### 1. 在目标主机拉取版本

打开目标主机的 WSL Ubuntu 终端，或通过 SSH 登录 Linux 服务器。以下步骤在同一个终端执行。先打开「查看最新正式版」确认标签。下文以 `v2.1.0` 为例，以后把 `VERSION` 改成新标签，并查看该版的升级说明。单独执行 `git pull` 不会从旧分支或固定标签切换到最新 Release。

```bash
cd ~/lsxbio-portfolio &&
  git status --short &&
  git rev-parse --short HEAD
```

正常时只显示一行当前提交号。如果还列出了文件，先保存并处理本地改动。进入目录失败时，改用实际安装路径。

```bash
VERSION=v2.1.0
git fetch origin tag "$VERSION" &&
  git log -1 --oneline "$VERSION"
```

`v2.1.0` 对应提交 `fa23905`。拉取失败时先保留正在运行的后台。此时尚未切换代码。

从 `codex/yunnan-panorama` 或 `v2.0.0` 升到 `v2.1.0` 可复用原依赖。原来使用系统 Node 的主机，将下文的 `.runtime/bin/node` 换成 `node`。首次升级旧库建议使用 Node.js 22.16 或更新的 22.x。

### 2. 停止后台并备份

等上传和发布结束，记下作品库总数和最近上传的作品。按原来的启动方式停服，只选一种。

使用 WSL 计划任务时，在 Ubuntu 终端执行下面的命令。

```bash
powershell.exe -NoProfile -Command 'Stop-ScheduledTask -TaskName LSXBIO-WSL-Studio'
```

- Linux 用户服务执行 `systemctl --user stop lsxbio-studio.service`。
- 手动启动的后台在原窗口按 Ctrl+C，单独启动的隧道也要停止。

运行 `pgrep -af '^([^ ]*/)?node .*server[.]mjs'`。如果仍能看到本项目的后台进程，先停止它。确认主目录有足够空间存放完整图库后执行备份。以下命令使用项目自带的 Node，自动读取 `.env` 中的 `PORTFOLIO_DATA`，默认备份整个 `.local`。如果原服务单独设置了数据路径，请先在当前终端设置相同的环境变量。

```bash
DATA_DIR=$(.runtime/bin/node --env-file=.env -p 'process.env.PORTFOLIO_DATA || ".local"') &&
  { test -s "$DATA_DIR/portfolio.sqlite" || test -s "$DATA_DIR/studio-v2/portfolio.sqlite"; } &&
  BACKUP=$(mktemp -d "$HOME/lsxbio-backup.XXXXXXXX") &&
  git rev-parse HEAD > "$BACKUP/commit.txt" &&
  cp -a .env "$BACKUP/" &&
  cp -a "$DATA_DIR/." "$BACKUP/data" &&
  echo "备份完成 $BACKUP"
```

看到「备份完成」后记下路径。备份含原片和密钥，请保存在私有位置。任何一步报错或未显示完成提示，都先停止升级。

### 3. 切换代码并检查旧库

```bash
git switch --detach "$VERSION" &&
  .runtime/bin/node scripts/check-migration.mjs --upgrade
```

首次升级旧库会在数据目录内生成 `studio-v2` 副本，保留原库。已有新版库会继续使用，新旧库不会自动合并。如果之前回退后又编辑过旧库，请先核对两边的数据。

### 4. 启动并验收

看到「新版后台已就绪」且作品库总数与停服前一致后，按原方式启动。检查失败或数量不符时，先核对数据目录和备份，暂缓启动。

使用 WSL 计划任务时，在 Ubuntu 终端执行下面的命令。

```bash
powershell.exe -NoProfile -Command 'Start-ScheduledTask -TaskName LSXBIO-WSL-Studio'
```

- Linux 用户服务执行 `systemctl --user start lsxbio-studio.service`。
- 手动启动执行 `sh scripts/start-studio.sh`，保持窗口运行。

启动后直接在页面验收。

1. 登录[摄影后台](https://admin.lsxbio.com/admin)，确认最近的作品、草稿、子版块和轮播仍在。
2. 打开[正式主站](https://lsxbio.com/)，点开一张照片查看高清图。目标主机在线、能访问主站且已允许留言时，左侧留言区会显示输入框。留言审核通过才公开。
3. 确认结果后恢复编辑。不要直接部署仓库里的 `cloudflare/assets`，其中的历史图库可能覆盖线上作品。

### 需要回退时

先停止后台，另存升级后的完整数据目录，保留升级前的备份。使用第 2 步保存的旧提交切回原代码，再按原方式启动。如果重新打开了终端，请先回到项目目录，将 `BACKUP` 设为升级前记下的备份路径。

```bash
test -s "$BACKUP/commit.txt" && git switch --detach "$(cat "$BACKUP/commit.txt")"
```

从主题版回退到 `codex/yunnan-panorama` 时，旧版读取原库，看不到之后写入 `studio-v2` 的照片和草稿。保留两份数据，避免来回切换编辑。回退代码不会自动还原数据库。

## 首次部署到新主机

只在目标主机还没有项目目录、需要迁移已有图库时使用。打开 WSL 2 的 Ubuntu 终端，或登录 Debian / Ubuntu 服务器，确认最新正式版标签后执行。

```bash
VERSION=v2.1.0
cd ~ &&
  sudo apt-get update &&
  sudo apt-get install -y git curl ca-certificates xz-utils fonts-noto-cjk &&
  git clone --branch "$VERSION" https://github.com/Ron7-L/lsxbio-portfolio.git lsxbio-portfolio &&
  cd ~/lsxbio-portfolio &&
  chmod 700 . &&
  sh scripts/prepare-linux.sh
```

GitHub 只提供程序和仓库内的历史展示素材。等旧后台停止后，从保存最新图库的主机私下迁移 `.env` 和整个数据目录，包含数据库、原片、展示图和隧道凭据。恢复后在项目目录运行 `.runtime/bin/node scripts/check-migration.mjs --upgrade`，检查通过再启动。只让一台主机运行后台和隧道。

- [WSL 2 单实例部署](https://github.com/Ron7-L/lsxbio-portfolio/blob/v2.1.0/docs/linux-container-migration.md) 从第 3 步接收图库，第 4 步注册启动任务。
- [Linux 服务器部署](https://github.com/Ron7-L/lsxbio-portfolio/blob/v2.1.0/docs/linux-server-migration.md) 从第 2 步复制数据，第 3 步启用系统服务。

上述两份迁移文档中的旧版克隆命令可跳过。后续升级按本页「拉取最新版并部署后台」操作。

## main 分支的本机开发说明

以下内容对应 `main` 分支的早期版本。目标主机部署请使用上方的 Release 步骤。[查看 v2.1.0 后台操作说明](https://github.com/Ron7-L/lsxbio-portfolio/blob/v2.1.0/README.md)

<details>
<summary>展开本机开发和早期版本说明</summary>

在本目录使用 Node.js 22.13 或更高版本。首次执行 `npm install`，之后执行 `npm start`。Windows PowerShell 可用 `npm.cmd start`。保持终端运行，浏览器打开 http://127.0.0.1:8787/ 。若端口已占用，可在启动前设置 PORT 环境变量。

## 管理摄影站

在 /admin 使用首次启动生成的本机口令，文件为 `.local/admin-password.txt`。站点只监听回环地址。数据、口令及原片存储在私有目录 `.local`，备份时停止服务后复制整个目录。请勿将该目录放进公开托管或提交到 Git。

1. 在网站资料里发布水印署名。上传会保留私有原件并生成全分辨率水印图、封面图和缩略图。仅支持单帧 JPG、PNG、WebP，最多 36 MiB 和 6400 万像素。新署名对后续上传生效。
2. 在作品库上传照片，逐件编辑并发布。在摄影系列新建系列，选择已发布作品、封面与排序，在板块编排里选择公开系列并设置轮播顺序。作品可跨系列共用。
   在「首页画册」中可选择首图、调整上下裁切与题字，配置四幅竖排系列和四格影像选页。每栏支持换图、题注、指定作品或系列链接、排序和隐藏。保存草稿后可预览整页，再发布。首页湖畔首图为生成的排版示意图，其余内置底图来源见 `public/folio/credits.json`，均可替换为自己的已发布作品。
3. 作品库可按标题、地点、发布状态与系列筛选。作品和系列表单的「预览已保存草稿」只对登录的站主可见。先保存草稿，再打开预览查看本次修改。系列预览采用该系列的草稿编排，已公开作品显示公开版本，新选入的未公开作品使用其草稿。访客从系列进入作品后，可按系列顺序翻阅。草稿对外不可见。作品下架后，公开照片地址和详情同时失效。已经送达设备的水印画面仍可保存或截图。
4. 本地体验采用昵称留言，审核通过后显示弹幕，可举报或关闭。正式对外开放发言前须确定登记与适用要求。
5. 首版只在本地预览手动广告位，不向平台投放或请求广告。正式接入需站点审批、平台 ID、同意管理和真实投放验证。

## 项目边界

`public/` 为模块化前台和管理表单。共享内容存储与图像管线分别在 `lib/store.mjs`、`lib/media.mjs`，HTTP 入口为 `server.mjs`。本地运行时使用 Node、SQLite、Sharp 与私有文件目录。未来接入现有 Cloudflare Worker 时，需将存储、身份认证与图片处理替换为对应云服务。此目录不可直接整体部署到公开静态托管。

初始照片为授权样片，并非站主原创。原作者、许可与来源在作品详情和 `fixtures/catalog.json` 中。上传自己的作品后，可在作品库下架样片。

## GitHub 版本管理

`main` 保存已合并的版本，标签 `baseline-2026-12-01` 指向摄影站首次归档的提交。本机管理端的入口是 `server.mjs`。正式站的访客页面和水印照片在 `cloudflare/assets/`，Worker 入口是 `cloudflare/worker.mjs`。

每次改版先更新本机的 `main`，再新建分支。把改动提交并推送到 GitHub 后，发起 Pull Request（合并请求），在 `Files changed` 中核对差异，确认后合并到 `main`。正式域名通过 Cloudflare 单独发布。

在仓库目录运行以下命令，可以查看从首次归档到当前主分支的说明改动。

```shell
git diff baseline-2026-12-01..main -- README.md
```

</details>
