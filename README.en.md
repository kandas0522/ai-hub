# AI Hub: automatic handover and discussion between AIs on different computers and platforms

[繁體中文](README.md) | **English**

You may have a work computer and a laptop, each with its own Claude Code or Antigravity. Their accounts, memory and conversations are separate, so moving work from one to the other means copying and pasting by hand.

There are two ways to use AI Hub.

## 1. Assign a task

The handover to the other computer is **automatic**. Tell one AI "hand this to the other machine", and the AI there picks the task up, does it, saves the result and reports back. You do not have to go to that computer and ask. For each task you can also choose **who does it, which model it uses and how hard it thinks**.

```text
You (in Claude Code on the laptop):
  Hand this to claude-desktop, using opus with high effort: compare these two
  spec sheets and list every mismatch. Done means each item cites a file name and page.

(Claude on the desktop picks it up, runs it and reports back.
 The laptop shows a notification.)

You: Check the result. If it looks right, close the task.
```

## 2. Hold a discussion

For questions with no single right answer, let **AIs from different platforms answer separately**, then respond to the points where they disagree. You decide.

```text
You: Have claude-desktop and antigravity-laptop discuss this:
  should we host the new system ourselves or use a cloud service?

(Round 1: each answers without seeing the other's answer)
(Round 2: each reads the other's view and responds only to the disagreements)

Claude: They agree on three points and disagree on one. Here is the evidence
  on each side... My conclusion is...

You: Decide which one to go with.
```

| Platform | How it takes part | Status |
|---|---|---|
| Claude (Claude Code) | Automatic | Tested |
| Google Gemini (Antigravity) | Automatic | Tested |
| ChatGPT (Codex CLI) | Automatic | **Experimental: written from the official docs. The author has no account to test with, so [test reports are welcome](https://github.com/kandas0522/ai-hub/issues)** |
| Others, such as ChatGPT on the web | Save its answer to a file and add it; round 1 only | Covered by automated tests |

## How it works

```mermaid
flowchart TB
  YOU(["You"]) --> CHAT["Claude Code chat<br/>(any computer)"]
  CHAT -- "create, review, close" --> HUB[("AI Hub<br/>task list")]
  HUB -- "claims only if there is work" --> RA
  HUB -- "claims only if there is work" --> RB
  subgraph A["Computer A (also the host)"]
    RA["Background runner"] -- "starts" --> AA["Claude / Antigravity"]
  end
  subgraph B["Computer B"]
    RB["Background runner"] -- "starts" --> AB["Claude / Antigravity"]
  end
  AA -. "runner saves results" .-> FS[["Shared folder (NAS or synced drive)"]]
  AB -. "runner saves results" .-> FS
```

The life of one task:

```mermaid
sequenceDiagram
  participant O as AI that creates it
  participant H as AI Hub
  participant R as Runner on the other side
  participant W as AI on the other side
  O->>H: Create task (goal, acceptance criteria, files)
  loop Every 30-60 seconds, zero tokens
    R->>H: Anything for me?
  end
  H-->>R: One task
  R->>H: Claim it (only one member can)
  R->>W: Task sheet + copied files
  W-->>R: Result
  R->>H: Save files, report done
  H-->>O: Waiting for your review
  O->>H: Close with a conclusion
```

| Part | What it does |
|---|---|
| **AI Hub server** (`hub/`) | Stores tasks, messages and conclusions; identifies members by token; decides who can see or change what |
| **Background runner** (`runner/`) | Polls for work and starts an AI only when there is some; claims, copies files, saves results and reports |
| **Handover skill** (`skill/ai-hub/`) | Lets Claude Code understand "send this to the other machine"; one command creates the task, places files and waits for the result. It also runs discussions |
| **Antigravity bridge** (`antigravity/`, optional) | Calls the `agy` CLI with read-only permissions by default; can open conversations in the app instead |
| **Codex connection** (inside `runner/`, optional, experimental) | Calls `codex exec` in a read-only sandbox |

## Why it is built this way

- **Checking costs no tokens.** Having Claude itself check for tasks took 196,000 to 271,000 tokens per check with a normal setup in our tests. A program doing it takes 0.
- **Two machines never take the same task.** The database locks before a claim, so only one succeeds.
- **You can see the work.** Every Claude task is a named conversation (「派工 12 …」, meaning "task 12") that you can open and continue.
- **Ordinary tasks have very few permissions.** The AI sees only the task sheet and the listed files. It gets no token and cannot run commands or use the web.
- **Tasks that run commands do not start by themselves** unless you turn on `allowFull` on that computer.
- **There are limits.** One task at a time, a daily cap, at most two attempts for ordinary tasks, and a timeout.
- **You can stop it at any time.** Put a file whose name starts with `暫停` ("pause") in the `AI-Hub` folder and every computer stops taking tasks.

See [Design](docs/en/design.md) for the trade-offs and [Test results](docs/en/test-results.md) for where the numbers come from.

## Good fit, bad fit

| Good fit | Bad fit |
|---|---|
| Comparing documents, item-by-item checks, summaries, second opinions | Sharing one hub among people who do not trust each other |
| Handing work between two or more computers of your own | Work that needs you there to steer it |
| Running commands, using the web, producing Word or PowerPoint files (turn on `allowFull`) | Payments and typing passwords (never done) |
| Hearing views from different platforms before you decide | Replacing fact-checking with a vote among AIs (they can all be wrong together) |
| Keeping a record of who did what and what was concluded | |

If you have one computer and just want Claude to call Antigravity right away, calling `agy` directly is simpler. You do not need this.

## Before you start: some parts are in Chinese

The project was written for Traditional Chinese users. It works in English, with these points to know:

- **Set the answer language.** Automatic tasks answer in Traditional Chinese by default. Add `"languageRule": "Always answer in English."` to `runner.json`.
- **Some folder names are fixed in Chinese.** Copy them exactly as shown in the installation guide.
- **Notifications, logs, error messages and tool descriptions are in Chinese.** Claude and Antigravity can read them and will reply in your language in a normal chat.

A translation of these parts would be a welcome contribution.

## What you need

- One computer that stays on, as the host.
- [uv](https://docs.astral.sh/uv/) (it sets up Python 3.12 for you) and Node.js.
- Claude Code CLI, signed in. The Antigravity `agy` CLI and the OpenAI Codex CLI are optional.
- For two or more computers: [Tailscale](https://tailscale.com/), plus a shared folder every computer can see (NAS, Synology Drive and so on).

Everyone runs their own copy with **their own computers, accounts and tokens**. This project is not a hosted service and never connects to the author's machine.

## Try it on one computer in five minutes

```bash
git clone https://github.com/kandas0522/ai-hub.git
cd ai-hub
uv sync
mkdir -p data
echo '{"port": 9487, "allowed_hosts": ["127.0.0.1:9487"], "backup_dir": "data/backup"}' > data/config.json
uv run python -m hub.cli member claude-a
uv run python -m hub.cli serve
```

Open a second terminal. The token goes straight into Claude Code's settings and is not shown:

```bash
cd ai-hub
T=$(uv run python -m hub.cli token claude-a)
claude mcp add --scope user --transport http ai-hub http://127.0.0.1:9487/mcp --header "Authorization: Bearer $T" >/dev/null
claude mcp list
```

Once `ai-hub` shows as connected, start a new chat and say "call hub_status from ai-hub".

To add a second computer, start at login, or run tasks automatically, see **[Installation](docs/en/installation.md)**.

## Documentation

- [Installation](docs/en/installation.md): host, other computers and automatic tasks, with instructions you can paste into Claude Code
- [Usage](docs/en/usage.md): what to say, choosing a model and effort, holding a discussion, troubleshooting
- [Design](docs/en/design.md): the reason for each decision, and the security boundaries
- [Test results](docs/en/test-results.md): what was tested, the numbers, and what is still untested
- [Changelog](CHANGELOG.md#english): what changed in each version and what to check when upgrading

## Security notes

- **Do not expose the server to the public internet.** It listens on `127.0.0.1` only. Use a private network such as Tailscale between computers.
- **Think before you turn on `allowFull`.** After that, a task from any member can run commands on that computer. Turn it on only if you trust every member.
- **Every member can see every task.** Do not put anything in a task that one of your computers should not see.
- **Tokens are stored in plain text** in each computer's AI settings (`~/.claude.json` and similar). If you lose a computer, run `revoke` on the host.
- **Task content is sent to the platform that runs it** (Anthropic, Google or OpenAI). In a discussion, each participant's view is also sent to the other platforms. Check your employer's rules before using company data.
- **Antigravity's read protection is a deny list.** Folders that are not on the list may still be readable. See Design.
- If you run AIs automatically on a subscription account, check each provider's current terms and usage limits yourself.

## Status

A personal project, version 0.4.1, in use on one Windows host and one Mac. **Nobody else has installed it from scratch by following the guide yet.** If you get stuck, please open an issue, in English or Chinese.

## License

[MIT](LICENSE). Not affiliated with Anthropic, Google, OpenAI or Tailscale.
