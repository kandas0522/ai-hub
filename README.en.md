# AI Hub: let AIs on different computers and accounts hand work to each other

[繁體中文](README.md) | **English**

You may have a work computer and a laptop, each with its own Claude Code or Antigravity. Their accounts, memory and conversations are separate, so moving work from one to the other means copying and pasting by hand.

AI Hub is a **shared task list** for them. Tell one AI "hand this to the other machine", and the other machine picks the task up, does it, saves the result and reports back.

```text
You (in Claude Code on the laptop):
  Create an ai-hub task for claude-desktop: compare these two spec sheets
  and list every mismatch. Done means each item cites a file name and page.

(Claude on the desktop picks it up, runs it and reports back.
 The laptop shows a notification.)

You: Check the result. If it looks right, close the task.
```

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
| **Antigravity bridge** (`antigravity/`, optional) | Calls the `agy` CLI with read-only permissions |

## Why it is built this way

- **Checking costs no tokens.** Having Claude itself check for tasks took 196,000 to 271,000 tokens per check with a normal setup in our tests. A program doing it takes 0.
- **Two machines never take the same task.** The database locks before a claim, so only one succeeds.
- **The AI never gets the token and cannot reach the hub** when it runs automatically. It sees only the task sheet and the listed files.
- **There are limits.** One task at a time, a daily cap, at most two attempts, and a timeout.
- **You can stop it at any time.** Put a file whose name starts with `暫停` ("pause") in the `AI-Hub` folder and every computer stops taking tasks.

See [Design](docs/en/design.md) for the trade-offs and [Test results](docs/en/test-results.md) for where the numbers come from.

## Good fit, bad fit

| Good fit | Bad fit |
|---|---|
| Comparing documents, item-by-item checks, summaries, second opinions | Work that needs the web, shell commands or sending email (create it as a "notify me only" task) |
| Handing work between two or more computers of your own | Producing Word or PowerPoint files directly (automatic tasks can only output text files) |
| Keeping a record of who did what and what was concluded | Sharing one hub among people who do not trust each other |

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
- Claude Code CLI, signed in. The Antigravity `agy` CLI is optional.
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
- [Usage](docs/en/usage.md): what to say, how to write a task, troubleshooting
- [Design](docs/en/design.md): the reason for each decision, and the security boundaries
- [Test results](docs/en/test-results.md): what was tested, the numbers, and what is still untested

## Security notes

- **Do not expose the server to the public internet.** It listens on `127.0.0.1` only. Use a private network such as Tailscale between computers.
- **Tokens are stored in plain text** in each computer's AI settings (`~/.claude.json` and similar). If you lose a computer, run `revoke` on the host.
- **Task content is sent to Anthropic or Google.** Check your employer's rules before using company data.
- **Antigravity's read protection is a deny list.** Folders that are not on the list may still be readable. See Design.
- If you run AIs automatically on a subscription account, check each provider's current terms and usage limits yourself.

## Status

A personal project, version 0.2.0, in use on one Windows host and one Mac. **Nobody else has installed it from scratch by following the guide yet.** If you get stuck, please open an issue, in English or Chinese.

## License

[MIT](LICENSE). Not affiliated with Anthropic, Google or Tailscale.
