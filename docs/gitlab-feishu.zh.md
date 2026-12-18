# GitLab + 飞书部署（不用 GitHub）

本分支给 dsh-superagent 加了一种"不用 GitHub"的部署方式：**需求只从飞书进来**，Worker 通过 SSH 把代码推到公司内部的 GitLab，再用 `scripts/gitlab-api` 开 MR，结果回到飞书话题里。

适用于：GitLab CE 13.x（API v4），DeepSeek Harness 0.2.x，Ubuntu 服务器。

## 和原版的区别

| | 原版（GitHub） | 本方式（GitLab + 飞书） |
| --- | --- | --- |
| 需求入口 | GitHub @ 提及、飞书 | 只有飞书 |
| 交付 | GitHub PR，PR 合并或关闭后工单自动结束 | GitLab MR，一个工单可以改多个仓库、每个仓库一个 MR；Worker 报告 `ready` 时工单结束，同一飞书话题里再说话会恢复它 |
| MR 上的评论、流水线 | 自动送到 Worker | **不会**自动送到。要跟进时在飞书话题里说一声，Worker 会自己去读 MR |
| 代码凭据 | `gh` 包装脚本 | git 走 SSH（agent 账号的密钥）；API 走 `gitlab-api`（token 放在文件里） |

怎么启用：**GitHub 来源卡片留空**（仓库和 CLI 都不填），并在 profile 里关掉 `dsh-superagent-github` 插件。这时飞书就成了唯一入口：飞书机器人没配好，部署检查就不会通过。

下面的命令以服务器用户 `neo`、GitLab 地址 `git.nas.moxigame.top`（SSH 端口 1022）、项目 `game-frontend-developer/bagpackdefense_frontend` 为例，换成你自己的值即可。

## 1. 依赖

```bash
sudo apt install -y tmux
```

还需要：Node.js 24 及以上、git 2.32 及以上、Python 3.8 及以上、`curl`（7.76 及以上，用于 `--fail-with-body`）、`lark-cli`（`npm i -g @larksuite/cli`）、DeepSeek Harness，并且 DSH 已经配好模型 provider。`pnpm` 版本不对没关系：仓库声明了 `pnpm@11.7.0`，pnpm 会自动切换。

## 2. GitLab：agent 账号、SSH 密钥、API token

1. 在 GitLab 上建一个专用用户，例如 `superagent-bot`，把它加进项目，角色选 **Developer**（能推分支、开 MR，但不能推受保护分支）。
2. 在服务器上给它生成一把**没有密码**的密钥。Worker 无法交互输入密码，有密码的密钥会让 push 直接失败：

   ```bash
   ssh-keygen -t ed25519 -N '' -C superagent-bot -f ~/.ssh/id_ed25519_gitlab_agent
   ```

   把 `~/.ssh/id_ed25519_gitlab_agent.pub` 的内容加到这个 agent 账号的 **Settings › SSH Keys**。
3. 在 `~/.ssh/config` 里加一个别名，确保这个仓库只用 agent 的密钥：

   ```
   Host gitlab-agent
     HostName git.nas.moxigame.top
     Port 1022
     User git
     IdentityFile ~/.ssh/id_ed25519_gitlab_agent
     IdentitiesOnly yes
   ```

   验证一下：

   ```bash
   git ls-remote git@gitlab-agent:game-frontend-developer/bagpackdefense_frontend.git HEAD
   ```

4. 用 agent 账号登录 GitLab，在 **Settings › Access Tokens** 建一个 scope 为 `api` 的 personal access token。

## 3. 本地 clone 和 `gitlab-api`

一个工单可以改多个仓库（例如客户端、服务端、GM 后台）。每个仓库在服务器上各 clone 一份；Worker 需要改哪个仓库，就从对应的 clone 开一个 worktree 到工单目录下。agent 账号要在每个项目里都是 Developer。

```bash
mkdir -p ~/src && cd ~/src && git clone git@gitlab-agent:game-frontend-developer/bagpackdefense_frontend.git && git clone git@gitlab-agent:game-backend-developer/bagpackdefense_backend.git && git clone git@gitlab-agent:game-backend-developer/bpd_gm.git
```

接着准备 `gitlab-api` 和 `gitlab-worktree` 的配置。脚本本身在第 5 步 clone 插件代码后链接过去：

```bash
mkdir -p ~/.config/gitlab-agent ~/.local/bin && chmod 700 ~/.config/gitlab-agent
```

```bash
printf 'http://git.nas.moxigame.top\n' > ~/.config/gitlab-agent/url
```

`repos` 文件登记 Worker 能动的项目，一行一个：`<简称> <项目路径> <本地 clone> <目标分支>`，字段里不能有空格。第 5 步会用模板 `examples/gitlab-feishu/repos` 生成它；只有一个仓库时写一行即可，调用时不用 `-p`。

token 只写进文件，不要出现在命令行历史里。运行下面这条命令，粘贴 token 后按 Ctrl-D 结束输入：

```bash
(umask 077; printf 'PRIVATE-TOKEN: %s\n' "$(cat)" > ~/.config/gitlab-agent/header)
```

`url` 要和你们 GitLab 网页的地址一致（`http` 还是 `https`、带不带端口）。

注意：`gitlab-api` 只是默认防线，不是安全边界。Worker 以你的系统用户身份运行，能读到这些文件。想要真正隔离，就用一个单独的系统用户来跑整个服务。

## 4. 飞书机器人

1. 在飞书开放平台创建"企业自建应用"，开启机器人能力。开通权限：接收消息事件、读取和发送群消息、读取群成员，以及"发送、删除消息表情回复"（有人在话题里让工单停止时，机器人在那条消息上加一个 👌，不另发消息；没开这个权限只是不加表情）。事件订阅里加"接收消息"，然后发布版本，并把机器人拉进要用的群。
2. 给机器人单独配一套 lark-cli（第一条命令从标准输入读 App Secret：粘贴后按 Ctrl-D）：

   ```bash
   LARKSUITE_CLI_CONFIG_DIR="$HOME/.lark-cli-dsh-superagent" lark-cli config init --app-id <cli_xxx> --app-secret-stdin
   ```

   ```bash
   LARKSUITE_CLI_CONFIG_DIR="$HOME/.lark-cli-dsh-superagent" lark-cli config strict-mode bot --global
   ```

   ```bash
   printf '#!/bin/sh\nexport LARKSUITE_CLI_CONFIG_DIR="$HOME/.lark-cli-dsh-superagent"\nexec lark-cli "$@"\n' > ~/.local/bin/lark-bot && chmod +x ~/.local/bin/lark-bot
   ```

## 5. 安装插件

```bash
git clone -b feat/gitlab-feishu-mode https://github.com/riceonlyfine/dsh-superagent-prototype.git ~/dsh-superagent && cd ~/dsh-superagent
```

```bash
pnpm install && pnpm build
```

把 `gitlab-api`、`gitlab-worktree`、`ticket-cleanup` 链接到 `~/.local/bin`，复制 `repos` 模板（路径不同就改一下）：

```bash
ln -sf ~/dsh-superagent/scripts/gitlab-api ~/dsh-superagent/scripts/gitlab-worktree ~/dsh-superagent/scripts/ticket-cleanup ~/.local/bin/ && cp ~/dsh-superagent/examples/gitlab-feishu/repos ~/.config/gitlab-agent/repos
```

验证：三个项目各打印出 `develop` 分支的 JSON，最后打印出 agent 账号的 JSON，就说明第 3 步的配置和权限都通了：

```bash
for p in client server gm; do ~/.local/bin/gitlab-api -p $p repository/branches/develop | head -c 200; echo; done; ~/.local/bin/gitlab-api me | head -c 200; echo
```

下面这条命令会从 Web 模板新建 `superagent` profile，**只在第一次安装时运行**。它会覆盖同名 profile。

```bash
dsh superagent --from-default-profile web --dump-config > /dev/null
```

```bash
dsh plugin --profile superagent add "link:$PWD"
```

插件声明的 DSH 版本范围是 `^0.2.1-alpha.2`，按严格 semver，0.2.2 的预发布版本（例如 0.2.2-rc.5）不在这个范围里。如果 `dsh plugin add` 或启动时因为版本被拒绝，再单独装一份 `@deepseek-ai/dsh@0.2.1-rc.3` 专门跑它。

## 6. profile 配置

```bash
cp examples/gitlab-feishu/profile.cordis.patch.yml ~/.dsh/profiles/superagent/cordis.patch.yml
```

把里面的 `stateDir` 改成绝对路径，例如 `/home/neo/.dsh/state/superagent`。这份配置会关掉 GitHub 插件、打开飞书插件。

## 7. 启动

```bash
scripts/dsh-superagent start
```

```bash
scripts/dsh-superagent status
```

`status` 返回 3 表示正在等待配置，这在第一次启动时是正常的。面板只监听服务器的 `127.0.0.1:3082`，在你自己的电脑上开一个 SSH 隧道：

```bash
ssh -L 3082:127.0.0.1:3082 neo@<服务器地址>
```

然后在浏览器打开 `http://127.0.0.1:3082`，在侧边栏点 **Superagent**。

## 8. 面板设置

1. **来源 › 飞书**：打开，机器人 CLI 填 `/home/neo/.local/bin/lark-bot`，然后选群（建议先选"仅 @"），保存。**不要**在 GitHub 卡片里填任何东西。
2. **策略 › 飞书**：添加允许派活的人，或选一个群同步成员。名单为空时，任何请求都不会变成工单。
3. **执行**：准备命令填下面这一行。它只把所有 clone 先 fetch 一遍，工单目录一开始是空的；Worker 判断要改哪些仓库后，用 `gitlab-worktree <简称>` 把它们分别检出到工单目录下的 `client/`、`server/`、`gm/`，分支都叫 `agent/<工单名>`。准备命令留空也行，`gitlab-worktree` 检出前会自己 fetch。

   ```sh
   /home/neo/.local/bin/gitlab-worktree --fetch-all
   ```

   如果服务器上还有能以你本人身份操作的命令行工具，把它们列进"禁用命令"。
4. **提示词**：
   - **交付要求（Delivery requirements）**：用 `examples/gitlab-feishu/delivery.md` 整段替换，填好里面的 `<…>`：GitLab 地址和提交身份。规则包括：@ 机器人的需求即使没说清是哪个仓库、要改成什么，也会接单，由 Worker 先在话题里问清楚再动手（不加这条，主 Session 会把这类需求直接忽略）；每个改动的仓库一个 MR；跨仓库时 MR 互相链接并写明合并顺序；汇报里列出全部 MR 链接。
   - **团队技能（Team skills）**：新建一个名为 `gitlab` 的技能，内容用 `examples/gitlab-feishu/skill-gitlab.md`，填好 GitLab 地址，并在表格里用一句话写清每个仓库是什么（引擎或框架、语言、放了什么）。Worker 靠这句话判断需求落在哪个仓库。

   两份模板里的路径、项目和分支是按本文的例子写的，不同就一起改。

## 9. 试一下

在已配置的飞书群里，用名单上的账号发：`@机器人 把 README 里的错别字 xxx 改掉`。一分钟内面板的概览里会出现工单，Worker 会在话题里确认一次。做完后，话题里会收到 MR 链接。

之后想让它跟进 MR 上的评审意见，就在同一个话题里 @ 它说"看一下 MR 上的评论"。

## 10. 守护（可选）

在你日常使用的 DSH profile（不是 `superagent`）里，按 `docs/006-deployment.md` 的 Hourly check 一节建一个每小时的定时检查。服务挂了，它会自动重启。

## 11. 定期清理工单目录

插件不会删除工单目录：工单结束后，有人在原话题里回复还能接着做。目录里的 worktree 和 clone 共用 git 历史，占空间的主要是构建产物，时间长了需要清理。`ticket-cleanup` 读取工单记录，找出结束超过 14 天的工单，删除它们的目录。服务运行时也可以跑。

先看看会删哪些（不加 `--delete` 只列出，不删除）：

```bash
~/.local/bin/ticket-cleanup --state-dir /home/neo/.dsh/state/superagent
```

`--state-dir` 填第 6 步 profile 配置里的 `stateDir`。没问题的话，用 `crontab -e` 加一行，每周日凌晨 4 点清理一次：

```
0 4 * * 0 /home/neo/.local/bin/ticket-cleanup --state-dir /home/neo/.dsh/state/superagent --delete >> /home/neo/ticket-cleanup.log 2>&1
```

- 用 `--days N` 改天数。还没结束的工单不会动。
- 目录里有未提交或未跟踪的文件，或者有还没推到远端的提交，这个目录会保留，日志里会写明原因。`.gitignore` 忽略的文件（`node_modules`、构建输出）不影响清理。
- 删除目录后，它会在 clone 里执行 `git worktree prune`。工单的本地分支 `agent/…` 的提交都已经在远端的话，也一并删掉。
- 删掉以后，旧话题里再有人追问，Worker 执行 `gitlab-worktree` 会从远端的 `agent/…` 分支接着做。远端分支也没了（MR 已合并并删除了源分支），就从 `develop` 重新开始。
- MR 如果用 squash 合并，合并后工单分支里的原始提交不在任何远端分支上，这个工单会一直因为"有还没推到远端的提交"被保留。确认 MR 已经合并后，手动删除这个目录即可。

## 排查

| 现象 | 原因和处理 |
| --- | --- |
| 部署检查报 `sourceUnset` | GitHub 留空时必须配好飞书机器人：检查飞书卡片上的 CLI 路径 |
| 报 `feishuUserIdentity` | lark-cli 没有设成 strict mode bot，重做第 4 步第 2 条 |
| Worker push 时报 `Permission denied (publickey)` | `~/.ssh/config` 的 `gitlab-agent` 别名没生效，或者密钥设了密码 |
| `gitlab-worktree` 失败，提示分支已被其他 worktree 检出 | 之前的工单留下了同名 worktree：在对应 clone 里 `git worktree list` 找到它，`git worktree remove` 后重试 |
| 工单失败，报 `fetching ref … failed: incorrect old value provided` 或 `cannot lock ref` | 几个工单同时在同一个 clone 里 fetch，互相冲突。新版 `gitlab-worktree` 会给每个 clone 加锁并重试一次：`git pull` 后在面板里点工单的「重试」。前面的 `post-quantum key exchange` 警告是 OpenSSH 客户端提示 GitLab 服务器的 SSH 版本较旧，不影响使用 |
| `gitlab-api` 返回 22 | GitLab 返回了 4xx 或 5xx，stderr 里是 GitLab 的原始报错：401 是 token 问题，404 是路径、项目名不对，或 agent 账号不在这个项目里 |
| 话题里说"停"之后工单停了，但那条消息上没有 👌 | 飞书应用没开"发送、删除消息表情回复"权限：开通并发布新版本。没有 @ 机器人的回复，飞书会一直显示未读，这是正常的 |
| `gitlab-api` 提示 `name a project with -p` | 登记了多个项目，调用时要用 `-p <简称>` 指明是哪个 |
| 工单结束后 clone 里留着 `agent/…` 分支和 worktree | 插件不会自动清理，按第 11 步定期运行 `ticket-cleanup` |
| `ticket-cleanup` 一直保留某个目录 | 日志里写了原因：有未提交的改动，或者有提交不在远端。确认不需要后手动删除这个目录，再在 clone 里 `git worktree prune` |
