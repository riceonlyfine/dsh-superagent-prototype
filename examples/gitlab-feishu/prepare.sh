# Prepare command for the Execution settings (one line there, or `sh <this file>`): a git worktree per ticket from a local
# clone of the GitLab project, on a branch named after the ticket. It runs in the execution root with the ticket's
# variables; DSH_SUPERAGENT_DIR must not exist yet. Replace /home/me/src/widgets and develop with your clone and base branch.
set -e
clone=/home/me/src/widgets
base=develop
git -C "$clone" fetch --prune origin
git -C "$clone" worktree add -b "agent/$DSH_SUPERAGENT_NAME" "$DSH_SUPERAGENT_DIR" "origin/$base"
