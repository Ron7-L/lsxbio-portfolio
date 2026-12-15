# 方案一：将摄影后台迁移到 Linux 服务器

本机是现在运行后台的 Windows 电脑。目标主机是一台独立的 Ubuntu 或 Debian 服务器，使用普通 Linux 账号登录，系统已启用 systemd。后台与 Cloudflare 隧道由一个系统服务托管。退出 SSH 后继续运行，服务器重启后自动启动。目标主机若为 Windows 上的 WSL 2，请使用[单 WSL 实例方案](linux-container-migration.md)。

## 1. 目标主机准备运行环境

在目标主机的 SSH 终端执行。准备脚本为 x86_64 或 ARM64 安装本项目使用的 Node.js、cloudflared 和图片处理依赖。目标主机需要足够空间保存整份图库和后续上传，并能向外连接 Cloudflare、验证码邮件服务。

```sh
sudo apt-get update
sudo apt-get install -y git curl ca-certificates xz-utils fonts-noto-cjk
cd ~
git clone --branch release/v2.0.0 https://github.com/Ron7-L/lsxbio-portfolio.git
cd ~/lsxbio-portfolio
chmod 700 .
sh scripts/prepare-linux.sh
```

如果目标主机已经部署旧版，请跳过克隆，使用 [v2.0.0 升级说明](upgrade-v2.md)。首次迁移请等准备脚本成功结束后再停本机。

## 2. 本机停后台，复制数据

等正在进行的上传和发布结束，通知摄影师暂停编辑。在本机 PowerShell 执行：

```powershell
cd 'C:\Users\liuyuanyuan\Documents\Codex\2026-11-12\xian\lsxbio-portfolio'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop-admin-for-move.ps1
```

从这个目录复制 `.env` 文件和整个 `.local` 文件夹。`.env` 保存邮件验证码和主站发布配置。`.local/portfolio.sqlite` 保存作品资料、系列及草稿，`.local/media` 保存原片和展示图，`.local/tunnel/connector.json` 让目标主机继续使用现有后台域名。连同目录里可能存在的 SQLite 临时文件一起复制，通过私密渠道传输。若目标主机已有图库，先分别备份、核对两边的数据，再决定使用哪一份。

目标主机支持 SSH 时，在刚才的本机 PowerShell 运行以下命令。将 `登录名@目标主机地址` 换成实际的 SSH 账号和地址。等待传输成功后再启动目标主机。

```powershell
scp -r .env .local 登录名@目标主机地址:lsxbio-portfolio/
```

## 3. 目标主机启动后台

回到目标主机的 SSH 终端，以克隆仓库的普通 Linux 账号运行：

```sh
cd ~/lsxbio-portfolio
chmod 600 .env
chmod -R u+rwX,go-rwx .local
mkdir -p ~/.config/systemd/user
cp deploy/lsxbio-studio.service ~/.config/systemd/user/
systemctl --user daemon-reload
sudo loginctl enable-linger "$(id -un)"
systemctl --user enable --now lsxbio-studio.service
```

现在可以关掉 SSH 窗口。目标主机保持开机、联网，后台通过原有隧道接入 `admin.lsxbio.com`。已发布的访客主站继续由 Cloudflare 提供。遇到启动问题，用 `journalctl --user -u lsxbio-studio.service -n 50 --no-pager` 查看原因。

## 4. 用手机验收

1. 手机切到移动网络，用无痕窗口打开[摄影后台](https://admin.lsxbio.com/admin)。用已授权邮箱收验证码，登录成功。
2. 打开一个熟悉的旧系列，点开其中一张旧照片，能看到高清图。
3. 上传一张测试照片，留在草稿。刷新后这张照片还在，点开可以查看。

验收后，通知摄影师恢复编辑。此后的原片和数据库都写在目标主机。移交本机前，先做好独立备份，再处理本机留存的原片、数据库和密钥副本。

## 更新和回退

从旧部署分支或固定标签切换新版请看[目标主机升级和回退](upgrade-v2.md)。以下拉取方式只适用于同一跟踪分支的更新。

今后可在任意开发电脑改代码并推送 GitHub。目标主机等当前上传和发布完成，在仓库目录执行：

```sh
systemctl --user stop lsxbio-studio.service
git pull --ff-only && sh scripts/prepare-linux.sh && systemctl --user start lsxbio-studio.service
```

若要切回本机，先在目标主机执行 `systemctl --user disable --now lsxbio-studio.service`。如果目标主机已接收新照片或编辑，先保存并同步最新数据。在本机仓库目录打开两个 PowerShell 窗口，分别执行 `npm.cmd start` 和 `npm.cmd run admin:tunnel`，让同一域名只接入一份可写图库。
