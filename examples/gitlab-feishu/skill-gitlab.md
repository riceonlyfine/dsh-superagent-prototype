GitLab in this deployment: the project <group/project> on <GitLab URL> (GitLab CE 13, API v4), reached through `<gitlab-api path>`, which acts as the agent's GitLab account and is limited to that project.

- `<gitlab-api path> me`: the agent's account.
- `<gitlab-api path> '<path>'`: GET a path inside the project, for example `merge_requests?source_branch=<branch>&state=opened`, `merge_requests/<iid>`, `merge_requests/<iid>/notes?sort=asc&per_page=100`, `merge_requests/<iid>/discussions?per_page=100`, `merge_requests/<iid>/pipelines`, `pipelines/<id>/jobs`, `jobs/<id>/trace`, `repository/branches/<branch>`.
- `<gitlab-api path> -X POST '<path>' --data-file <file or ->`: create, with a JSON body. Open an MR with `merge_requests` and `{"source_branch": "...", "target_branch": "...", "title": "...", "description": "...", "remove_source_branch": true}`; comment with `merge_requests/<iid>/notes` and `{"body": "..."}`; reply in a review discussion with `merge_requests/<iid>/discussions/<discussion id>/notes`.
- `-X PUT` updates, for example `merge_requests/<iid>` with `{"description": "..."}`, or resolves a discussion with `merge_requests/<iid>/discussions/<discussion id>` and `{"resolved": true}`.

Paths are relative to the project; URL-encode branch names that contain `/` in a path segment (`agent%2Ffix-x`), not in a query. The output is GitLab's JSON; a 4xx or 5xx exits 22 with GitLab's message on stderr. An MR is named by its `iid`, and its link is `web_url`.
Before opening an MR, check that none is open for the ticket branch, and update that one instead.
Write JSON bodies to a file in the ticket directory or pipe them on stdin; never put a token in a command or a file you commit.
