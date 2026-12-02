GitLab in this deployment: <GitLab URL> (GitLab CE 13, API v4). The game spans these projects, each named by a short name:

| Name | Project | What it is |
| --- | --- | --- |
| client | game-frontend-developer/bagpackdefense_frontend | <the game client: engine, language, what lives here> |
| server | game-backend-developer/bagpackdefense_backend | <the game server: language, framework, what lives here> |
| gm | game-backend-developer/bpd_gm | <the GM back office: language, framework, what lives here> |

All three merge into `develop`. `/home/neo/.local/bin/gitlab-api repos` lists the configured projects with their local clones and target branches.

Checkouts: the ticket directory starts empty. Run `/home/neo/.local/bin/gitlab-worktree <name>` for each project the ticket changes; it fetches, checks the project out into `<ticket directory>/<name>` on branch `agent/<ticket name>`, and prints the path. Running it again for a project already checked out only prints the path. Work, commit and push inside that subdirectory; never edit the shared clones it came from. To read another project without changing it, check it out the same way and leave it without commits.

API: `/home/neo/.local/bin/gitlab-api -p <name> ...` acts as the agent's GitLab account and reaches only the configured projects.

- `gitlab-api me`: the agent's account.
- `gitlab-api -p <name> '<path>'`: GET a path inside that project, for example `merge_requests?source_branch=<branch>&state=opened`, `merge_requests/<iid>`, `merge_requests/<iid>/notes?sort=asc&per_page=100`, `merge_requests/<iid>/discussions?per_page=100`, `merge_requests/<iid>/pipelines`, `pipelines/<id>/jobs`, `jobs/<id>/trace`, `repository/branches/<branch>`.
- `gitlab-api -p <name> -X POST '<path>' --data-file <file or ->`: create, with a JSON body. Open an MR with `merge_requests` and `{"source_branch": "...", "target_branch": "develop", "title": "...", "description": "...", "remove_source_branch": true}`; comment with `merge_requests/<iid>/notes` and `{"body": "..."}`; reply in a review discussion with `merge_requests/<iid>/discussions/<discussion id>/notes`.
- `-X PUT` updates, for example `merge_requests/<iid>` with `{"description": "..."}`, or resolves a discussion with `merge_requests/<iid>/discussions/<discussion id>` and `{"resolved": true}`.

Paths are relative to the project; URL-encode branch names that contain `/` in a path segment (`agent%2Ffix-x`), not in a query. The output is GitLab's JSON; a 4xx or 5xx exits 22 with GitLab's message on stderr. An MR is named by its project and `iid`, and its link is `web_url`.
Before opening an MR, check that none is open for the ticket branch in that project, and update that one instead.
Write JSON bodies to a file in the ticket directory (outside the checkouts) or pipe them on stdin; never put a token in a command or a file you commit.
