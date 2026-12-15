# LSXBIO v2.0.0 后台升级

适用于从 `codex/yunnan-panorama`（`08d962c`）升级的目标主机。前台已支持旧清单和新版清单。升级期间先暂停上传、编辑和发布。旧后台的「发布到主站」会把旧前台一起发布回去。

## 已经运行在 WSL 的目标主机

1. 在目标主机的 Ubuntu 窗口进入原项目，确认没有待保存的代码改动，先取回版本。若第一条命令失败或第二条显示文件改动，请先保留本地改动再继续。

```sh
cd ~/lsxbio-portfolio
git status --short
git fetch origin tag v2.0.0
```

2. 如果使用项目提供的 Windows 计划任务，执行下面的命令停后台。手动运行的后台在原窗口用 Ctrl+C 停止。确认编辑和上传已停止后，备份 `.env` 和整个 `.local` 到私有位置。若设置了 `PORTFOLIO_DATA`，以它指向的目录为准。

```sh
powershell.exe -NoProfile -Command 'Stop-ScheduledTask -TaskName LSXBIO-WSL-Studio'
pgrep -af '^node server\.mjs'
```

如果仍列出本项目的后台进程，请先停止它。保持同一时间只有一个后台连接现有隧道。

3. 在同一个项目目录切换到固定版本。原先已按项目脚本部署的机器可复用运行环境和依赖。缺少依赖或 Node.js 版本过旧时，先在切换后执行 `sh scripts/prepare-linux.sh`，再运行检查。

```sh
git switch --detach v2.0.0 &&
  .runtime/bin/node scripts/check-migration.mjs --upgrade
```

检查会读取目标主机的配置、数据库、每张原片和三种展示图，首次升级时生成新版副本。只在看到「新版后台已就绪」并确认作品数与停服前一致后启动。若报缺少文件，先补齐目标主机的备份。不要从开发电脑复制图库覆盖目标主机。

4. 使用原计划任务重新启动。原来手动运行的可改用 `sh scripts/start-studio.sh` 并保持终端运行。

```sh
powershell.exe -NoProfile -Command 'Start-ScheduledTask -TaskName LSXBIO-WSL-Studio'
```

Linux 系统服务的部署方式相同，把停、启动命令分别换成 `systemctl --user stop lsxbio-studio.service` 和 `systemctl --user start lsxbio-studio.service`。

## 打开页面验收

登录[摄影后台](https://admin.lsxbio.com/admin)，核对旧照片、草稿和子版块选片。站点预览应能从「山水风光」进入「云南风光」并打开高清图。上传一张仅入库的草稿，刷新后应看得到，主站不应新增照片。无需通过发布来验收升级。

## 数据和回退

旧版保留 `.local/portfolio.sqlite` 和 `.local/media`。新版用 `.local/studio-v2/portfolio.sqlite` 和 `.local/studio-v2/media`。同一磁盘优先用硬链接复用不可变的照片文件，文件系统不支持时会复制，请预留一份图库的空间。硬链接无法防止磁盘损坏或原地改写文件，独立备份仍需保留。已使用主题版数据库的环境沿用原目录。迁移到新机器时请复制完整私有数据目录。

新版按旧首页卡片已保存的系列编号建立关联，保持作品编号、顺序、系列选片、已发布内容和草稿分离。没有明确关联的系列保留在「待归类」，未分配照片保留在作品库。正式站不会自动收到草稿或因后台重启而变更。

需要回退时先停后台并备份整个数据目录。执行 `git switch --detach 08d962c`，再按原方式启动。旧版读原库，看不到升级后新增的照片和编辑。新版副本仍会保留。回退后若在旧库继续编辑，再升级前请先核对两边差异，已有的新版副本不会自动合并旧库后续改动。

以后更新时，先取回新的版本标签再切换，按该版本说明检查数据。`git pull` 在固定标签上不会自动升级。
