# 方案二：将摄影后台迁移到 Windows 的一个 WSL 2 实例

本机是现在运行后台的电脑。目标主机是摄影师的 Windows 电脑。整个后台使用目标主机上的一个 WSL 2 Ubuntu 发行版。Node.js 负责登录、编辑和保存图片，cloudflared 负责接入 `admin.lsxbio.com`。两者在同一个 Ubuntu 里运行，只注册一个启动任务。全程无需 Docker、第二个容器或重新绑定域名。独立 Linux 服务器请使用[Linux 服务器方案](linux-server-migration.md)。

## 1. 目标主机确认 WSL 2

在目标主机的 Windows PowerShell 运行：

```powershell
wsl -l -v
```

如果已有 Ubuntu 且 VERSION 是 2，打开这个 Ubuntu，直接到第 2 步。首次安装时，用管理员 PowerShell 运行 `wsl --install -d Ubuntu`，按提示重启，打开 Ubuntu 并创建 Linux 用户名和密码。此后使用拥有该发行版的同一个 Windows 账号。[微软 WSL 安装说明](https://learn.microsoft.com/zh-cn/windows/wsl/install)

## 2. 目标主机准备后台

以下命令在目标主机的 Ubuntu 窗口执行。项目和图库保存在 Linux 家目录 `~/lsxbio-portfolio`。准备脚本会安装 Node.js、cloudflared 和图片处理依赖。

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

## 3. 本机停后台，目标主机接收图库

等正在进行的上传和发布结束，通知摄影师暂停编辑。在本机 PowerShell 执行：

```powershell
cd 'C:\Users\liuyuanyuan\Documents\Codex\2026-11-12\xian\lsxbio-portfolio'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop-admin-for-move.ps1
```

从这个目录复制 `.env` 文件和整个 `.local` 文件夹。`.env` 保存邮件验证码和主站发布配置。`.local/portfolio.sqlite` 保存作品资料、系列及草稿，`.local/media` 保存原片和展示图，`.local/tunnel/connector.json` 让目标主机继续使用现有后台域名。连同目录里可能存在的 SQLite 临时文件一起复制，通过私密渠道传输。若目标主机已有图库，先分别备份、核对两边的数据，再决定使用哪一份。

最直观的传输方式是用加密移动硬盘，把这两项从本机带到目标主机。在目标主机的 Ubuntu 窗口执行：

```sh
cd ~/lsxbio-portfolio
explorer.exe .
```

在弹出的文件夹中，应该能看到 `server.mjs`。将 `.env` 和 `.local` 粘贴在它旁边，等待复制完成。可以在资源管理器的「查看」里打开「隐藏的项目」。原片会随 WSL 数据保存在目标主机硬盘上。

## 4. 目标主机设置后台常驻

保持在刚才的 Ubuntu 窗口，执行：

```sh
cd ~/lsxbio-portfolio
chmod 600 .env
chmod -R u+rwX,go-rwx .local
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w "$PWD/scripts/register-wsl-studio.ps1")" -Distribution "$WSL_DISTRO_NAME"
```

这一步在目标主机 Windows 任务计划程序中注册 `LSXBIO-WSL-Studio`，立即启动，以后在这个 Windows 账号登录时自动启动。现在可以关闭 Ubuntu 和 PowerShell 窗口，也可以锁屏。重启 Windows 后需先登录这个账号。目标主机应保持开机、联网，并在需要远程使用时保持唤醒。睡眠、关机或退出 Windows 账号都会影响后台可用性。已经发布到 Cloudflare 的主站仍可浏览。

## 5. 用手机验收

1. 手机切到移动网络，用无痕窗口打开[摄影后台](https://admin.lsxbio.com/admin)。用已授权邮箱收验证码，登录成功。
2. 打开一个熟悉的旧系列，点开其中一张旧照片，能看到高清图。
3. 上传一张测试照片，留在草稿。刷新后这张照片还在，点开可以查看。

验收后，通知摄影师恢复编辑。此后的原片和数据库都写在目标主机。移交本机前，先做好独立备份，再处理本机留存的原片、数据库和密钥副本。

## 更新和回退

从旧部署分支或固定标签切换新版请看[目标主机升级和回退](upgrade-v2.md)。以下拉取方式只适用于同一跟踪分支的更新。

今后可在其他电脑改代码、推送 GitHub。目标主机等当前上传和发布结束，在 Ubuntu 窗口依次执行：

```sh
cd ~/lsxbio-portfolio
pkill -TERM -f '^node server\.mjs --with-tunnel$'
git pull --ff-only && sh scripts/prepare-linux.sh && powershell.exe -NoProfile -Command 'Start-ScheduledTask -TaskName LSXBIO-WSL-Studio'
```

若要切回本机，先在目标主机的 Windows 任务计划程序中禁用 `LSXBIO-WSL-Studio`，然后在 Ubuntu 执行上面的 `pkill` 命令停止当前后台。如果目标主机已经收到新照片或编辑，先保留并同步最新数据。在本机仓库目录打开两个 PowerShell 窗口，分别执行 `npm.cmd start` 和 `npm.cmd run admin:tunnel` 恢复服务。
