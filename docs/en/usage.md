# Usage

[繁體中文](../使用說明.md) | **English**

## What to say

| You want to | Say to the AI |
|---|---|
| Hand over work | "Create an ai-hub task for claude-desktop: … Done means …" |
| See progress | "List the current ai-hub tasks" |
| Add information or discuss | "Post a message on ai-hub task 12: …" |
| Review | "Look at the result of task 12 and close it if it is right" |
| Send it back | "Reopen task 12, because …" |

Only the member that created a task can close it, and a conclusion is required.

## What a task needs

The other AI **cannot see your conversation and does not read your CLAUDE.md**, so the task must be complete:

- **Goal and limits**: what to do and what not to do.
- **Acceptance criteria**: something that can be checked, such as "every item cites a page number". Automatic tasks cannot be created without them.
- **Files**: put them in the shared folder and list the relative path and sha256. The other computer waits until the files have fully synced.
- **Data class**: `general` or `company`. Only members marked `--company` on the host can see `company` tasks. Others do not even see the title.
- **Automatic or manual**: tasks run automatically by default. For work that needs the web, shell commands, email or changes to real files, ask for `auto=false`. The other side then only shows a notification.

## Task status

| Status | Meaning |
|---|---|
| `open` | Waiting to be claimed |
| `claimed` | Someone is working on it |
| `blocked` | Stuck; a message says what is missing |
| `done` | Finished, waiting for the creator's review |
| `closed` / `cancelled` | Closed / cancelled |

Results are saved in `AI-Hub/任務/<id>_<title>/結果/`. A second run is saved as `結果-2` and never overwrites the first.

## Pause

Put a file whose name starts with `暫停` ("pause"), such as `暫停.txt`, in the `AI-Hub` folder. Every computer stops taking new tasks until you delete it. A task that has already started will finish.

## Host commands

Run these in the project folder on the host, as `uv run python -m hub.cli …`:

| Command | Purpose |
|---|---|
| `member <name> [--company]` | Add a member or change its access to company data (leaving out `--company` removes it) |
| `invite <name>` | Create a single-use enrollment code |
| `token <name>` | Issue a new token; the old one stops working at once |
| `revoke <name>` | Disable a member |
| `backup` | Back up now |

## Troubleshooting

| Problem | Check first |
|---|---|
| Cannot connect | Is the host on? Does `/health` answer? Is Tailscale connected on both sides? |
| 401 | The token is no longer valid. Create a new enrollment code |
| 421 | The address or port is not in `allowed_hosts` |
| The AI says there is no ai-hub tool | Start a new chat. If that does not help, restart the app |
| A task stays `open` | Look at `runner.log`: paused, daily limit reached, quota too low, or waiting for files to sync |
