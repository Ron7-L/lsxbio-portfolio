# LSXBIO v2.1.0 后台升级

适用于已运行 `codex/yunnan-panorama` 或 `v2.0.0` 的目标主机。依赖未变。已有运行环境可直接复用。升级在目标主机的原项目目录中完成，不需要本机的数据库或照片。

## 1. 获取版本

在目标主机的 WSL 或 Linux 终端打开原项目。下方使用默认路径。先记录当前提交，方便回退。如果工作区有改动，先保存这些改动。

```sh
cd ~/lsxbio-portfolio
git status --short
git rev-parse HEAD
git fetch origin tag v2.1.0
```

## 2. 停后台并备份

等上传和发布结束，停掉后台。使用项目提供的 WSL 计划任务时，在 WSL 中执行下面的命令。使用 Linux 服务时执行 `systemctl --user stop lsxbio-studio.service`。手动启动的进程用 Ctrl+C 停止。

```sh
powershell.exe -NoProfile -Command 'Stop-ScheduledTask -TaskName LSXBIO-WSL-Studio'
pgrep -af '^node server\.mjs'
```

确认本项目已停。把目标主机上的 `.env` 和整个 `.local` 备份到项目以外的私有位置。如果设置了 `PORTFOLIO_DATA`，备份它指向的完整目录，并保留原启动环境。不要覆盖或移走原目录。

## 3. 切换并检查

```sh
git switch --detach v2.1.0 &&
  .runtime/bin/node scripts/check-migration.mjs --upgrade
```

使用系统 Node 时把 `.runtime/bin/node` 替换为原来的 `node`。首次升级旧库推荐 Node.js 22.16 或更新的 22.x。检查会读取原片和三种展示图，大图库需要一些时间。出现错误时先停止升级并核对数据目录和备份。确认显示「新版后台已就绪」，作品库数量与停服前一致。

旧版首次升级会在原数据目录下生成 `studio-v2`，原库保留。已有 `studio-v2` 或已使用主题版的数据库会直接沿用，自动补建上传归类记录表。照片文件优先使用硬链接，不支持硬链接的磁盘需要预留一份图库的空间。已有的新版副本不会合并旧库后来的写入，若之前回退过并在旧库继续编辑，请先核对两边数量和最近的作品。

## 4. 按原方式启动

WSL 计划任务使用下面的命令。Linux 服务使用 `systemctl --user start lsxbio-studio.service`。手动启动可使用 `sh scripts/start-studio.sh` 并保持运行。三种方式只选原来的一种。

```sh
powershell.exe -NoProfile -Command 'Start-ScheduledTask -TaskName LSXBIO-WSL-Studio'
```

## 5. 在页面上验收

1. 通过 [后台](https://admin.lsxbio.com/admin) 登录，核对最近上传的照片、草稿、子版块和轮播。升级本身不会发布照片。
2. 在 [主站](https://lsxbio.com/) 刷新页面，打开左侧留言。目标主机在线、能访问主站清单且允许留言时会出现输入框。新留言审核通过才会展示，作品页只显示对应作品的留言。无需新增密钥或修改隧道。图库和高清图由 Cloudflare 独立提供。
3. 后续发布请先在「发布到主站」中打开「发布效果预览」，核对作品数量、选片和轮播。旧后台或仓库中的历史静态图库会覆盖新版前台，请勿用它们重新发布。

## 回退

先停后台、备份当前完整数据目录，再用 `git switch --detach` 加上第 1 步记录的提交号，按原方式启动。首次从旧部署升级后回退到旧部署时，旧版读原库，无法看到升级后的新增内容。保留新版副本，避免在两个库里交替修改。回退到旧版后主站留言暂时不可用。
