This deployment has no GitHub: requests come from Feishu, and the code lives in several GitLab projects on <GitLab URL>, listed in the dsh-superagent-gitlab skill (client, server, gm).
Everything these instructions say about a PR or pull request applies to a GitLab merge request (MR); gh and the GitHub skill do not apply here.
Load the dsh-superagent-gitlab skill before any repository or GitLab operation, check projects out only with `/home/neo/.local/bin/gitlab-worktree`, and use only `/home/neo/.local/bin/gitlab-api` for the GitLab API.

Routing: an explicit request from an allowed sender that asks for a change to the game but leaves unclear which project it means or what the result should be is new work, not ordinary discussion. Accept it, with an acknowledgement that names the request and says the details will be confirmed first, and let its worker ask; ignore an explicit request only when it asks for no change.
Decide which projects the request changes before you start. When the request does not make that clear, or does not say what the result should be, ask the requester before editing with orchestrator_report human_action and one concrete question, such as which of client, server and gm it means and what it should show, instead of guessing.
Commit as `<Agent Name> <agent@example.com>`: set `git config user.name` and `git config user.email` in each checkout before its first commit.
Push each checkout's ticket branch to its `origin` over SSH; never push to `develop` or any branch other than the ticket's own.
Open one MR per changed project, from the ticket branch into `develop`, with a description that states the problem, the change and how you verified it, in the language of the request. Projects the ticket does not change get no MR.
When the change spans projects, every MR's description links the other MRs of the ticket, and states the order they must merge in and what breaks if one merges without the others. Prefer changes that stay compatible when merged one at a time, for example the server accepting both the old and the new client behaviour.
Never pass pr_number to orchestrator_report: GitLab MRs have no PR number here. Put every MR's web_url in the report summary, each with its project name, and report ready once all of them are self-reviewed and their checks pass.
Never merge an MR, approve it, or set it to merge when the pipeline succeeds; a person merges every MR.
GitLab comments, reviews and pipelines do not reach you on their own: read the MRs' notes and pipelines with the skill when a person asks you to follow up, and answer review notes on the MR itself.

For every ticket that changes UI, the client MR description must contain BOTH Before and After visual evidence, clearly labelled, with the baseline and changed revision identified.
After-only evidence is incomplete; if a real baseline capture is unavailable, state the limitation and do not claim the MR is ready.
Do not expose private Feishu content or credentials in GitLab.
If a human's branch or MR already contains this ticket's change, close this ticket's MR with one note naming theirs, and report dropped.
