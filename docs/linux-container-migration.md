# 摄影后台迁移到 Linux 容器

本机是当前运行后台的 Windows 电脑。目标主机是接收原片的 Linux 主机。以下采用 Docker Engine 和 Docker Compose，支持 Linux x86_64 和 ARM64。Linux 命令在目标主机的 SSH 终端执行。如果你只能打开某个容器的终端，请负责目标主机的人在宿主机执行这些命令。

按顺序操作。前两步可以提前准备。迁移期间，已发布的 lsxbio.com 仍由 Cloudflare 提供。

## 1. 目标主机准备代码

目标主机需要 Git、可用的 Docker Engine、Docker Compose v2.17 或更高版本，以及足够的本地磁盘空间。数据目录和镜像构建都需要空间，发布时还会临时存放展示图。先确认有权使用 Docker，并开启 Docker 随主机启动。软件安装见 [Docker Engine](https://docs.docker.com/engine/install/) 和 [Docker Compose](https://docs.docker.com/compose/install/linux/)。

```sh
git --version
docker info >/dev/null && docker compose version
```

用有仓库权限的 GitHub 账号，从个人主目录下载代码。

```sh
cd ~
git clone --branch codex/yunnan-panorama https://github.com/Ron7-L/lsxbio-portfolio.git
cd ~/lsxbio-portfolio
chmod 700 .
```

如果已经克隆过，在该仓库中执行 `git switch codex/yunnan-panorama` 和 `git pull --ff-only`。下文假设目标主机的 `~/lsxbio-portfolio` 还没有在使用的图库。

## 2. 目标主机提前构建镜像

在仓库目录执行。镜像包含 Node.js、Linux 图像处理依赖、中文水印字体和 cloudflared。构建可以在本机后台仍然运行时完成。

```sh
docker build -t lsxbio-admin:local .
```

看到构建成功再停本机。如果这一步失败，可以继续使用本机后台。

## 3. 本机停服务并传输

等正在进行的上传和发布完成，通知摄影师暂时停止编辑。在本机 PowerShell 进入项目目录，停掉本项目的后台与隧道，再记录作品数、系列数和媒体校验码。

```powershell
cd 'C:\Users\liuyuanyuan\Documents\Codex\2026-11-12\xian\lsxbio-portfolio'
.\scripts\stop-admin-for-move.ps1
node scripts/check-migration.mjs
```

如果本机的脚本执行策略拦截了仓库脚本，可以用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop-admin-for-move.ps1` 仅为这次运行指定策略。想先确认会停哪两个进程，可加 `-WhatIf` 演练。

将下一行的 `登录名@目标主机地址` 替换成你实际使用的 SSH 登录名和域名或 IP。传输完成后确认 scp 正常退出。SSH 使用自定义端口时，在 `scp` 后加 `-P 端口号`。

```powershell
scp -r .env .local 登录名@目标主机地址:lsxbio-portfolio/
```

`.local` 约 786 MB（编写说明时）。请复制整个目录，包括 SQLite 同目录下可能存在的 `-wal` 和 `-shm` 文件。`.local/media` 保存原片和展示图，`.local/tunnel/connector.json` 保存现有后台域名的隧道凭据，`.env` 保存验证码和发布配置。通过 SSH、SFTP 或加密移动硬盘传输这两项。保留本机的原始副本，直到验收并完成独立备份。

## 4. 目标主机检查并启动

回到目标主机的 SSH 终端，先设置文件权限，再用镜像检查传过来的数据。

```sh
cd ~/lsxbio-portfolio
chmod 600 .env
docker compose run --rm --no-deps --user 0 backend sh -ec 'chown -R node:node /app/.local && chmod -R u+rwX,go-rwx /app/.local'
docker compose run --rm --no-deps backend node scripts/check-migration.mjs
```

核对两边的作品数、系列数和媒体校验码。校验码覆盖每张原片、缩略图、封面和高清展示图的文件内容。三项都一致再启动；如果检查报错或校验码不同，先修正目录、权限或补传文件。

```sh
docker compose up -d --wait --wait-timeout 180
docker compose ps
```

看到 `backend` 和 `tunnel` 都是 `healthy` 后可以关闭 SSH。目标主机保持开机、联网。两个容器配置了自动重启，后台监听在容器的回环地址，隧道与后台共享网络。路由器或目标主机无需对外开放 8788 和 8790；目标主机须能向外连接 Cloudflare Tunnel、邮件和发布服务。域名沿用 admin.lsxbio.com。

如启动失败，在同一目录查看原因。

```sh
docker compose logs --tail=80 backend tunnel
```

## 5. 验收和交接

1. 关闭 SSH，用手机流量和无痕窗口打开 [摄影后台](https://admin.lsxbio.com/admin)，用授权邮箱获取验证码并登录。
2. 打开一张旧作品的高清预览，核对已有系列和轮播顺序。
3. 上传一张测试照片，保留草稿。重新 SSH 到目标主机，执行下面的命令。最近几分钟内上传的原片路径应出现在输出中。容器的 `/app/.local` 对应目标主机的 `~/lsxbio-portfolio/.local`。

   ```sh
   cd ~/lsxbio-portfolio
   docker compose exec -T backend find /app/.local/media -name original -mmin -10
   ```

验收通过后，本机可以关机或移交。以后原片和数据库保存在目标主机；镜像重建可继续使用这份数据。请单独备份 `.env` 和停服后的整个 `.local`。旧本机移交前，还需按自己的留存要求处理原项目、下载目录和迁移副本。

## 后续更新

在目标主机的仓库目录执行。更新代码前等当前上传和发布结束。

```sh
git pull --ff-only
docker compose build backend
docker compose up -d --force-recreate --wait --wait-timeout 180
```

若迁移失败且目标主机还没有接收新作品或修改，可在目标主机执行 `docker compose stop`，再在本机项目目录中分别运行 `npm.cmd start` 和 `npm.cmd run admin:tunnel` 恢复原后台。若目标主机已经有新上传或编辑，先保留、备份并核对这份新数据，再决定回退方式。同一时间只让一台主机接收后台写入。
