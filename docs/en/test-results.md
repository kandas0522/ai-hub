# Test results

[繁體中文](../實測紀錄.md) | **English**

These results come from the author's setup: one Windows host and one Mac with different accounts, on December 22-23, 2026. The sample is very small, so treat the numbers as rough magnitudes.

## Tokens needed to check for tasks once

Measured on the Mac when there were no tasks:

| Method | Tokens per check | At API prices |
|---|---|---|
| `claude -p`, normal setup (Opus 5.6) | 196,000 to 271,000 (4 runs) | US$0.43 to 0.48 |
| `claude -p`, minimal setup (Haiku 5.5, ai-hub only) | about 6,800 (1 run) | under US$0.001 |
| A program asks directly | **0** | **0** |

- Most tokens in the normal setup are cache reads. The cost comes from loading rules, skills and tool lists at startup, so your numbers may be very different.
- On a Pro plan, one normal check used an estimated 0.5% of the 5-hour limit (plausible range 0.3% to 1%). The app shows whole percentages only, so this is an estimate.

## Automatic runs (0.2.0, the older single-call mode)

| Task | Run by | From creation to done | Input tokens | Output tokens |
|---|---|---|---|---|
| Two-sentence question (Mac to Windows) | Claude Sonnet | 22 s | 3,934 | 338 |
| Two-sentence question (Mac to itself) | Claude Sonnet | 47 s | 3,975 | 193 |
| Read one file and extract three rules | Antigravity (Gemini 4 Carbon) | 84 s | 26,579 (plus 20,345 cached) | 2,134 |

Times include waiting for the next check, which is every 60 seconds on the Mac. The tasks differ in difficulty, so do not use them to compare models.

## Tasks and discussions in 0.4.0

All run on the Mac against a temporary AI Hub, once each:

| What | Run by | Run time | Input tokens | Output tokens |
|---|---|---|---|---|
| Ordinary task: read one small file | Claude Sonnet | 11 s | 26,752 | 405 |
| Ordinary task with `haiku` and `low` | Claude Haiku | 11 s | 28,504 | 638 |
| Ordinary task with `low` effort | Antigravity (Gemini 4 Carbon Low) | 14 s | 25,533 (plus 20,359 cached) | 290 |
| Full task: run one command and save the output | Claude Sonnet | 21 s | **384,935** | 1,701 |
| Discussion: two platforms, two rounds, 4 tasks | Claude Sonnet and Antigravity | 2 min 11 s in total | 90,137 (plus 44,024 cached) | 9,727 |

- Claude's input numbers include cached tokens and count the context again on every turn, so they are higher than in the single-call mode of 0.2.0.
- A full task loads that computer's CLAUDE.md and skills. The author has many rules, which is why the number is so high. Do not use full tasks unless you need to run commands.
- In round 2, Claude accepted one of Antigravity's arguments, changed its view and said why. Both had reached the same conclusion in round 1, so how well it works with opposing positions is still unknown.

## Features and security

- Automated tests cover the server rules and the runner, including simultaneous claims, single-use codes, restorable backups, waiting for files to sync, malicious file names, timeouts, resuming after an interruption, model and effort settings, and keeping round 1 answers hidden in discussions.
- After the server was killed, the Windows scheduler restarted it within about 5 minutes (293 seconds measured).
- With `languageRule` set to English, one automatic run with Claude Sonnet answered in English. The lines the runner itself adds (file location, token usage) are still in Chinese.
- With `allowFull` off, a full task only showed a notification. It ran after `allowFull` was turned on.
- An Antigravity model and effort combination that does not exist was reported as blocked; the model was not swapped.
- With `agy` 1.6.2 on the Mac, an allowed file was readable and a protected file was refused by an enforced rule. Version 1.5.32 was also tested.

## Attachment fixes in 0.4.1

Tested once each in the author's own setup. This public version uses the same code but has only been through the automated tests:

- Mac: two online-only attachments downloaded by themselves and the task finished in 11 seconds.
- Mac to Windows (RaiDrive), with a small text file and a 2 MB file: the task started after about 38 seconds. One earlier task took about 12 minutes, but the two were not compared side by side, so the fix may not explain the whole difference.

## Not tested yet

- Someone else installing from scratch with the [installation guide](installation.md), including the Windows scheduler commands in this public version.
- Linux.
- Recovery after an actual reboot or after sleep.
- Long periods or large numbers of tasks.
- **The Codex connection**: tested only against a fake Codex, never with a real ChatGPT account.
- English answers with Haiku: one run still answered in Chinese. The instruction was strengthened afterwards but not tested again.
- Antigravity app conversations (`"app": true`) in this public version. The author's own version was tested; this one has only passed automated tests.
- Discussions with three or more participants, or across two computers.
