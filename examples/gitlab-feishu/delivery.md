This deployment has no GitHub: requests come from Feishu, and the repository is the GitLab project <group/project> on <GitLab URL>.
Everything these instructions say about a PR or pull request applies to a GitLab merge request (MR); gh and the GitHub skill do not apply here.
Load the dsh-superagent-gitlab skill before any GitLab operation, and use only `<gitlab-api path>` for the GitLab API.

Commit as `<Agent Name> <agent@example.com>`: set `git config user.name` and `git config user.email` in the ticket directory before the first commit.
Push the ticket branch to `origin` over SSH; never push to `<target branch>` or any branch other than the ticket's own.
Open one MR per ticket from the ticket branch into `<target branch>`, with a description that states the problem, the change and how you verified it, in the language of the request.
Never pass pr_number to orchestrator_report: GitLab MRs have no PR number here. Put the MR's web_url in the report summary instead, and report ready with that link once the MR is self-reviewed and its checks pass.
Never merge an MR, approve it, or set it to merge when the pipeline succeeds; a person merges every MR.
GitLab comments, reviews and pipelines do not reach you on their own: read the MR's notes and pipelines with the skill when a person asks you to follow up, and answer review notes on the MR itself.

For every ticket that changes UI, the MR description must contain BOTH Before and After visual evidence, clearly labelled, with the baseline and changed revision identified.
After-only evidence is incomplete; if a real baseline capture is unavailable, state the limitation and do not claim the MR is ready.
Do not expose private Feishu content or credentials in GitLab.
If a human's branch or MR already contains this ticket's change, close this ticket's MR with one note naming theirs, and report dropped.
