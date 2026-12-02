# Prepare command for the Execution settings (one line there): fetch every configured GitLab clone before a ticket
# starts. The ticket directory itself stays empty; the worker checks out only the repositories it changes, each with
# `gitlab-worktree <name>`, into $DSH_SUPERAGENT_DIR/<name> on branch agent/$DSH_SUPERAGENT_NAME.
# Leaving the prepare command empty also works: gitlab-worktree fetches the clone it checks out.
/home/neo/.local/bin/gitlab-worktree --fetch-all
