# GitLab + 飞书部署（不用 GitHub）

本分支给 dsh-superagent 加了一种"不用 GitHub"的部署方式：**需求只从飞书进来**，Worker 通过 SSH 把代码推到公司内部的 GitLab，再用 `scripts/gitlab-api` 开 MR，结果回到飞书话题里。

适用于：GitLab CE 13.x（API v4），DeepSeek Harness 0.2.x，Ubuntu 服务器。

## 和原版的区别

| | 原版（GitHub） | 本方式（GitLab + 飞书） |
| --- | --- | --- |
| 需求入口 | GitHub @ 提及、飞书 | 只有飞书 |
| 交付 | GitHub PR，PR 合并或关闭后工单自动结束 | GitLab MR；Worker 报告 `ready` 时工单结束，同一飞书话题里再说话会恢复它 |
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

每个工单都会从这个 clone 上开一个 worktree：

```bash
mkdir -p ~/src && git clone git@gitlab-agent:game-frontend-developer/bagpackdefense_frontend.git ~/src/bagpackdefense_frontend
```

接着准备 `gitlab-api` 的配置。脚本本身在第 5 步 clone 插件代码后链接过去：

```bash
mkdir -p ~/.config/gitlab-agent ~/.local/bin && chmod 700 ~/.config/gitlab-agent
```

```bash
printf 'http://git.nas.moxigame.top\n' > ~/.config/gitlab-agent/url && printf 'game-frontend-developer/bagpackdefense_frontend\n' > ~/.config/gitlab-agent/project
```

token 只写进文件，不要出现在命令行历史里。运行下面这条命令，粘贴 token 后按 Ctrl-D 结束输入：

```bash
(umask 077; printf 'PRIVATE-TOKEN: %s\n' "$(cat)" > ~/.config/gitlab-agent/header)
```

`url` 要和你们 GitLab 网页的地址一致（`http` 还是 `https`、带不带端口）。

注意：`gitlab-api` 只是默认防线，不是安全边界。Worker 以你的系统用户身份运行，能读到这些文件。想要真正隔离，就用一个单独的系统用户来跑整个服务。

## 4. 飞书机器人

1. 在飞书开放平台创建"企业自建应用"，开启机器人能力。开通权限：接收消息事件、读取和发送群消息、读取群成员。事件订阅里加"接收消息"，然后发布版本，并把机器人拉进要用的群。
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

把 `gitlab-api` 链接到 `~/.local/bin` 并验证。打印出 agent 账号的 JSON，就说明第 3 步的配置通了：

```bash
ln -sf ~/dsh-superagent/scripts/gitlab-api ~/.local/bin/gitlab-api && ~/.local/bin/gitlab-api me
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
3. **执行**：准备命令填下面这一行（换成你的 clone 路径和基准分支）：

   ```sh
   git -C /home/neo/src/bagpackdefense_frontend fetch --prune origin && git -C /home/neo/src/bagpackdefense_frontend worktree add -b "agent/$DSH_SUPERAGENT_NAME" "$DSH_SUPERAGENT_DIR" origin/develop
   ```

   如果服务器上还有能以你本人身份操作的命令行工具，把它们列进"禁用命令"。
4. **提示词**：
   - **交付要求（Delivery requirements）**：用 `examples/gitlab-feishu/delivery.md` 整段替换，并填好里面的 `<…>`：GitLab 地址、项目、目标分支、提交身份，以及 `gitlab-api` 的绝对路径 `/home/neo/.local/bin/gitlab-api`。
   - **团队技能（Team skills）**：新建一个名为 `gitlab` 的技能，内容用 `examples/gitlab-feishu/skill-gitlab.md`，同样把 `<…>` 填好。

## 9. 试一下

在已配置的飞书群里，用名单上的账号发：`@机器人 把 README 里的错别字 xxx 改掉`。一分钟内面板的概览里会出现工单，Worker 会在话题里确认一次。做完后，话题里会收到 MR 链接。

之后想让它跟进 MR 上的评审意见，就在同一个话题里 @ 它说"看一下 MR 上的评论"。

## 10. 守护（可选）

在你日常使用的 DSH profile（不是 `superagent`）里，按 `docs/006-deployment.md` 的 Hourly check 一节建一个每小时的定时检查。服务挂了，它会自动重启。

## 排查

| 现象 | 原因和处理 |
| --- | --- |
| 部署检查报 `sourceUnset` | GitHub 留空时必须配好飞书机器人：检查飞书卡片上的 CLI 路径 |
| 报 `feishuUserIdentity` | lark-cli 没有设成 strict mode bot，重做第 4 步第 2 条 |
| Worker push 时报 `Permission denied (publickey)` | `~/.ssh/config` 的 `gitlab-agent` 别名没生效，或者密钥设了密码 |
| 准备命令失败，提示 worktree 或分支已存在 | 同名分支是之前留下的：在 clone 里删掉 `agent/<名字>` 分支和对应 worktree 后重试 |
| `gitlab-api` 返回 22 | GitLab 返回了 4xx 或 5xx，stderr 里是 GitLab 的原始报错：401 是 token 问题，404 是路径或项目名不对 |
