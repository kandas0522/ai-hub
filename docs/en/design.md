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
| Only the creator can close a task, with a conclusion | "Done" from the worker is not enough; someone has to review it |
| A program does the polling | MCP cannot wake an AI up, and an AI that polls uses too many tokens |
| A program claims, saves and reports | These steps have one right answer and need no model judgment |

## Limits on automatic runs

Nobody is there to press "allow" during an automatic run, so the defaults are strict:

- **The AI gets only** the task sheet, a fixed set of basic rules, and the files listed in `files`, copied to a temporary folder.
- **Claude cannot** write files, run commands, use the web or use other MCP servers. Only `Read`, `Grep` and `Glob` are enabled.
- **The AI cannot create new tasks**, so there are no chain reactions.
- **The program saves the results.** File names are cleaned first, so they cannot leave the results folder or overwrite existing files.
- **Caps**: one task at a time, a daily count, a time limit and at most two attempts. Antigravity tasks are not taken when the 5-hour Gemini quota is below 20%.

For work that needs more, use `auto=false` and handle it yourself. Do not loosen the automatic mode.

## Known limits

- **Antigravity's read protection is a deny list.** `agy` has no setting for "read only this folder", so the bridge lists what is off limits: company data, system, your `protect` list, and common credential and personal folders. Other locations may still be readable.
- **`agy` updates itself, and its permission behavior has changed before.** Check that the protection still works after an update.
- **The `company` label covers only tasks in the hub.** If a file syncs to a computer, other programs there can read it. Manage access to the shared folder separately.
- **Task content may contain malicious instructions.** The basic rules tell the AI to treat files as data, but that is no guarantee. The real protection is the permission limits above.
- **It suits one person with several computers.** Every member can see general tasks; there are no finer permissions.
- When the host is off, no computer can hand over work.

## Code layout

| File | Contents |
|---|---|
| `hub/store.py` | All rules and the database: who can see and change what |
| `hub/server.py` | MCP tools, token checks, `/health`, `/enroll`, `/pending` |
| `hub/cli.py` | Host commands and backups |
| `runner/runner.mjs` | The background runner, using only built-in Node modules |
| `antigravity/agy.mjs` | Calls `agy` with read-only permissions |

In the code, `AI Data` means the shared folder, which is `aiData` in the settings.

## Development and tests

```bash
uv sync
uv run pytest -q
node --test runner/runner.test.mjs
```

The runner tests start a real server with a temporary database and a fake AI, so they use no tokens.
