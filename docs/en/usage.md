# Usage

[繁體中文](../使用說明.md) | **English**

## What to say

| You want to | Say to the AI |
|---|---|
| Hand over work | "Hand this to claude-desktop: … Done means …" |
| Choose model and effort | "Hand this to claude-desktop, using opus with high effort: …" |
| Hold a discussion | "Have claude-desktop and antigravity-laptop discuss this: …" |
| See progress | "Any AI Hub tasks for me?" or "Is task 12 done?" |
| Supply missing information | "Answer task 12: the port is 8443, please continue" |
| Review | "Look at the result of task 12 and close it if it is right" |

With the [handover skill](installation.md#part-4-install-the-handover-skill) installed, Claude Code understands these sentences. You can also type `/ai-hub assign …`, `/ai-hub discuss …` or `/ai-hub status`. If you type only `/ai-hub`, it asks which one you want. In Antigravity, or without the skill, say "use ai-hub to create a task for …".

Any member can close a task, and a conclusion is required. If a member closes someone else's task, its name is added to the conclusion.

## What you can choose for each task

| Setting | Value | If you leave it out |
|---|---|---|
| Who does it | A member name, such as `claude-desktop` or `antigravity-laptop` | Required when using the skill |
| Model | For Claude, an alias such as `sonnet` or `opus`, or a full model name. For Antigravity, a name such as `gemini-4-carbon`; list them with `node ~/.ai-hub/antigravity/agy.mjs models`. For Codex, an OpenAI model name | The other computer's default |
| Effort | `low`, `medium`, `high`, `xhigh` or `max` | The other computer's default |
| Ordinary or full | Use full (`--full`) only to run commands, use the web, change settings or produce Word or PowerPoint files | Ordinary |

- Not every model supports every effort level. If a combination does not exist in Antigravity, the task is reported as blocked; the model is never swapped silently.
- The report names the model that was actually used and the tokens spent. Neither is available for Antigravity app conversations.
- Antigravity tasks with a chosen model or effort always run in the background, not in the app.

You can also run the command yourself:

```bash
S=~/.claude/skills/ai-hub/scripts/hub.mjs
node "$S" send --to claude-desktop --title "Compare specs" --detail "Compare the two spec sheets and list every mismatch" --accept "Each item cites a file name and page" --file a.pdf --file b.pdf --model opus --effort high --wait
```

## What a task needs

In an ordinary task, the AI **cannot see your conversation and does not read your CLAUDE.md**, so the task must be complete:

- **Goal and limits**: what to do and what not to do.
- **Acceptance criteria**: something that can be checked, such as "every item cites a page number". Tasks cannot be created without them.
- **Files**: the skill computes the hashes and places the files in the shared folder. The other computer waits until they have fully synced.
- **Leave out**: passwords and tokens. Every member can see the task.

A full task uses the complete Claude Code on that computer, so it does read that computer's CLAUDE.md. It runs automatically only if `allowFull` is on there; otherwise you just get a notification. If it fails or is interrupted, it is not retried, so the same change is never made twice.

## Have different platforms discuss a question

Tell Claude Code: "Have claude-desktop and antigravity-laptop discuss this: …". You can also run the commands yourself:

```bash
node "$S" discuss --title "Hosting" --topic-file topic.md --with claude-desktop:opus:high,antigravity-laptop --file requirements.pdf
node "$S" discuss-next "<discussion folder>"
node "$S" discuss-close "<discussion folder>" "Use the cloud service, because …"
```

Each entry in `--with` is `member:model:effort`. The last two are optional.

| Step | Who | What happens |
|---|---|---|
| Round 1 | Each participant | Answers alone, without seeing the other answers |
| Round 2 | Each participant | Reads the other views and responds only to disagreements: keep or change position, with evidence |
| Sorting | The Claude in front of you | Splits the result into agreed, disputed and conclusion |
| Decision | You | Decide the disputed points, then close |

- **Why answer alone first**: it keeps later answers from simply agreeing with the first. In round 2 the others are called A and B, with no platform names, so nobody judges by brand.
- **Two rounds at most**: each round costs another round of usage. If you only want separate opinions, add `--rounds 1`.
- **Usage**: two participants and two rounds make 4 tasks, which count toward each computer's daily limit.
- **If it stops**: the command waits up to 9 minutes. Use `discuss-next` to carry on; it never creates a task twice. If someone is stuck, supply what is missing or add `--skip` to leave them out.
- **AIs that are not connected**, such as ChatGPT on the web: paste the topic there, save the answer as `ChatGPT.md`, and add `--opinion ChatGPT.md`. They take part in round 1 only.
- Everything is kept in `AI-Hub/討論/<time>_<title>/` in the shared folder.

**Agreement does not mean correct.** Different platforms can share the same wrong information, so check key facts yourself.

## Task status

| Status | Meaning |
|---|---|
| `open` | Waiting to be claimed |
| `claimed` | Someone is working on it |
| `blocked` | Stuck; a message says what is missing. It runs again once you supply it |
| `done` | Finished, waiting for your review |
| `closed` / `cancelled` | Closed / cancelled |

Results are saved in `AI-Hub/任務/<id>_<title>/結果/`. A second run is saved as `結果-2` and never overwrites the first.

## Pause

Put a file whose name starts with `暫停` ("pause"), such as `暫停.txt`, in the `AI-Hub` folder. Every computer stops taking new tasks until you delete it. A task that has already started will finish.

## Host commands

Run these in the project folder on the host, as `uv run python -m hub.cli …`:

| Command | Purpose |
|---|---|
| `member <name>` | Add a member |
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
| `Workspace not trusted` | Trust the work folder (installation guide, part 3, step 4), then use `answer` to run the task again |
| `runner.log` shows `error -11, read` (Mac) | The file is still online-only. From 0.4.1 it downloads by itself; if you upgraded, add `MaterializeDatalessFiles` to the plist as described in the [changelog](../../CHANGELOG.md#english) |
| A full task only shows a notification | `allowFull` is not on in that computer's `runner.json` |
| One task appears twice in the Claude sidebar | Normal: one entry is local, one is remote control. It runs only once. Set `remoteControl` to `false` if you do not want this |
