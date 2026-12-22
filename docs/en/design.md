# Design

[繁體中文](../設計說明.md) | **English**

## The problem

One person has AIs with different accounts on different computers. Each is capable on its own. What is missing is the **handover**: who does what, how far it got, and what was concluded. So this is a task list. It is not a chat room or a framework for AIs that organize themselves.

## Main decisions

| Decision | Reason |
|---|---|
| An MCP server | Claude Code and Antigravity both support it, so there is no need for two plugins |
| The host is an ordinary computer; the NAS only exchanges files | A database needs a reliable local disk, and nothing has to be installed on the NAS |
| Listen on `127.0.0.1` only, forwarded by Tailscale | No public port and no certificates to manage |
| The token decides identity | An AI cannot claim to be another member. The database stores only hashes |
| Single-use enrollment codes | What travels between computers is a code that stops working after use, not a long-lived token |
| Closing needs a conclusion, and closing for someone else is noted | "Done" from the worker is not enough; someone has to review it. All members are one person's computers, so any of them may close it |
| Model and effort belong to the task | Easy and hard work can use different models. Leave them out to use that computer's default |
| A program runs discussions, two rounds at most | Who answers when, and who sees what, follow fixed rules and need no model judgment. Answering alone first reduces echoing; the round limit controls usage |
| A person decides the outcome of a discussion | Agreement does not mean correct, and a vote does not replace fact-checking |
| A program does the polling | MCP cannot wake an AI up, and an AI that polls uses too many tokens |
| A program claims, saves and reports | These steps have one right answer and need no model judgment |

## Limits on automatic runs

Nobody is there to press "allow" during an automatic run, so ordinary tasks are tightly limited:

- **The AI gets only** the task sheet, a fixed set of basic rules, and the files listed in `files`, copied to a work folder.
- **Claude can only** read the work folder and write results to `output/`. It cannot run commands, use the web or use other MCP servers.
- **Antigravity by default** is read-only: no writing, commands or web. The program saves its results.
- **The AI cannot create new tasks**, so there are no chain reactions.
- **The program saves the results.** A second run is saved separately and never overwrites existing files.
- **Caps**: one task at a time, a daily count, a time limit and at most two attempts for ordinary tasks. Antigravity tasks are not taken when the 5-hour Gemini quota is below 20%.

### Full tasks

A task with `full=true` starts the complete Claude Code on that computer. It can run commands, use the web and change settings, and it reads that computer's CLAUDE.md and skills. Each action is judged by Claude Code's auto permission mode. **That is a model's judgment, not a guarantee.**

- It is off by default. It needs `"allowFull": true` in that computer's own `runner.json`; whoever creates the task cannot change it.
- Once it is on, a leaked token from any member lets someone run commands on that computer.
- The limit is 60 minutes (`fullTimeoutMin`). A task that fails, times out or is interrupted is not retried, because it may be half done.
- The basic rules say: leave original files alone, send or delete only what the task names, never pay or type passwords. These are instructions, not limits enforced by the program.

### Antigravity in the app

With `"app": true` on a member, tasks open as app conversations you can watch. The cost is that **writing and reading are not restricted by the program**, only by the wording of the task, so this is off by default. If the app is not open, the task falls back to the read-only background mode.

### Codex (experimental)

Runs `codex exec` in its read-only sandbox, without your personal settings, without saving the session and with web search off. The program saves the results. The official docs do not say whether the read-only sandbox can read files outside the work folder, so assume that it **can**.

## Known limits

- **Antigravity's read protection is a deny list.** `agy` has no setting for "read only this folder", so the bridge lists what is off limits: system, your `protect` list, and common credential and personal folders. Other locations may still be readable.
- **`agy` updates itself, and its permission behavior has changed before.** Check that the protection still works after an update.
- **Access to the shared folder is separate.** If a file syncs to a computer, other programs there can read it.
- **Background conversations rely on `claude --bg` and the app's local interface.** Either may change between versions, so send a small task first after an update.
- **Task content may contain malicious instructions.** The basic rules tell the AI to treat files as data, but that is no guarantee. The real protection is the permission limits above.
- **It suits one person with several computers.** Every member can see every task; there are no finer permissions.
- When the host is off, no computer can hand over work.

## Code layout

| File | Contents |
|---|---|
| `hub/store.py` | All rules and the database: who can see and change what |
| `hub/server.py` | MCP tools, token checks, `/health`, `/enroll`, `/pending` |
| `hub/cli.py` | Host commands and backups |
| `runner/runner.mjs` | The background runner, using only built-in Node modules |
| `antigravity/agy.mjs` | Calls `agy` with read-only permissions, or opens an app conversation |
| `skill/ai-hub/` | The handover skill: `SKILL.md` tells Claude when and how to use it, `hub.mjs` creates tasks and places files |

In the code, `AI Data` means the shared folder, which is `aiData` in the settings.

## Development and tests

```bash
uv sync
uv run pytest -q
node --test runner/runner.test.mjs
```

The runner tests start a real server with a temporary database and a fake AI, so they use no tokens.
