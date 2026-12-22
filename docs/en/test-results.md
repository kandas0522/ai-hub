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

## Automatic runs

| Task | Run by | From creation to done | Input tokens | Output tokens |
|---|---|---|---|---|
| Two-sentence question (Mac to Windows) | Claude Sonnet | 22 s | 3,934 | 338 |
| Two-sentence question (Mac to itself) | Claude Sonnet | 47 s | 3,975 | 193 |
| Read one file and extract three rules | Antigravity (Gemini 4 Carbon) | 84 s | 26,579 (plus 20,345 cached) | 2,134 |

Times include waiting for the next check, which is every 60 seconds on the Mac. The tasks differ in difficulty, so do not use them to compare models.

## Features and security

- Automated tests cover the server rules and the runner, including simultaneous claims, hidden company tasks, single-use codes, restorable backups, waiting for files to sync, malicious file names, timeouts and resuming after an interruption.
- After the server was killed, the Windows scheduler restarted it within about 5 minutes (293 seconds measured).
- With `languageRule` set to English, one automatic run with Claude Sonnet answered in English. The lines the runner itself adds (file location, token usage) are still in Chinese.
- With `agy` 1.5.32 on the Mac, a test file in the working folder was readable and three protected locations were refused.

## Not tested yet

- Someone else installing from scratch with the [installation guide](installation.md), including the Windows scheduler commands in this public version.
- Linux.
- Recovery after an actual reboot or after sleep.
- Long periods or large numbers of tasks.
- `languageRule` in English with Antigravity.
