# Installation

[繁體中文](../安裝說明.md) | **English**

There are three parts: the host, the other computers, and automatic tasks. With a single computer, do part 1 and then go to part 3.

Replace anything in `<…>` with your own value. Choose your own member names, such as `claude-desktop`, `claude-laptop` or `antigravity-laptop`, with one name per AI account.

## Part 1: the host

Pick a computer that stays on. The database lives on its local disk. **Do not put it on a NAS or in a synced folder**, where SQLite is easily corrupted.

1. Get the code and create the environment:

   ```bash
   git clone https://github.com/kandas0522/ai-hub.git
   cd ai-hub
   uv sync
   ```

2. Copy [`examples/config.json`](../../examples/config.json) to `data/config.json` and set three values:

   | Field | Meaning |
   |---|---|
   | `port` | Port number, 9487 by default |
   | `allowed_hosts` | Allowed addresses, including the port. Anything else is refused |
   | `backup_dir` | Backup folder. This one may be on a NAS |

3. Create the members. Add `--company` only for those allowed to see company data:

   ```bash
   uv run python -m hub.cli member claude-desktop --company
   uv run python -m hub.cli member claude-laptop
   uv run python -m hub.cli member antigravity-laptop
   ```

4. Start it, then check from another terminal that it returns `{"ok":true}`:

   ```bash
   uv run python -m hub.cli serve
   ```

   ```bash
   curl -s http://127.0.0.1:9487/health
   ```

5. To let your other computers connect, publish it to your own devices with Tailscale:

   ```bash
   tailscale serve --bg --https=9487 http://127.0.0.1:9487
   ```

   Shields Up must be off in Tailscale on the host. Otherwise other computers cannot connect, and you cannot see the problem by testing from the host itself.

### Start automatically (Windows)

> The author's host runs from Task Scheduler, but the commands below were tidied up for this public version and **have not been verified on a clean Windows machine**.

Run this in PowerShell from the project folder. It checks every 5 minutes and starts the server if it is not running:

```powershell
$dir = (Get-Location).Path
$act = New-ScheduledTaskAction -Execute "$dir\.venv\Scripts\pythonw.exe" -Argument "-m hub.cli serve" -WorkingDirectory $dir
$trg = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
$set = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit 0 -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "AI-Hub" -Action $act -Trigger $trg -Settings $set
```

The backup command is `python -m hub.cli backup`; schedule it daily the same way. It reads each backup back to verify it and keeps the latest 30.

## Part 2: connect the AI on each computer

1. On the **host**, create an enrollment code for each member. It is valid for 7 days and works once:

   ```bash
   uv run python -m hub.cli invite claude-laptop
   ```

2. On **that computer**, paste this into Claude Code after filling in the address and code:

   ````text
   Connect this computer to my AI Hub (an MCP server). Never show the token in the chat.
   Address: H=https://<host name>.<tailnet>.ts.net:9487
   Enrollment code for member claude-laptop: <code>

   1. Check first. If anything fails, stop and tell me before using the code:
      curl -s $H/health returns {"ok":true}; the claude command works; claude mcp list does not show ai-hub yet.
   2. Do this in a single shell command and do not print T:
      T=$(curl -s -X POST $H/enroll -H 'content-type: application/json' -d '{"code":"<code>"}' | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
      Make sure T is not empty, then run:
      claude mcp add --scope user --transport http ai-hub $H/mcp --header "Authorization: Bearer $T" >/dev/null
   3. claude mcp list must show ai-hub as connected.
   ````

3. For Antigravity, get a token with a separate enrollment code, then run:

   ```bash
   agy mcp add --header "Authorization: Bearer $T" ai-hub $H/mcp >/dev/null
   ```

4. **Start a new chat** and say "call hub_status from ai-hub". `you_are` should be this computer's member name. Chats that were already open may not see the new tools.

## Part 3: automatic tasks

After this part, the computer runs tasks as they arrive, without asking you. Read "Limits on automatic runs" in [Design](design.md) first.

1. Create these folders in the shared folder. **The Chinese names are fixed in the code, so copy them exactly:**

   ```text
   <shared folder>/AI-Hub/
   ├─ 任務/        tasks: general tasks, one folder each
   ├─ 公司資料/    company data: tasks marked as company
   ├─ 共用規則/    shared rules: read only when a task lists them
   └─ 系統/        system: backups and so on; AIs do not read it
   ```

   Each task folder contains `輸入` (input) and `結果` (results).

2. Install the runner. On Windows, replace `~` with your user folder:

   ```bash
   mkdir -p ~/.ai-hub/data ~/.ai-hub/antigravity
   cp runner/runner.mjs ~/.ai-hub/
   cp antigravity/agy.mjs ~/.ai-hub/antigravity/
   cp examples/runner.json ~/.ai-hub/data/runner.json
   ```

3. Edit `~/.ai-hub/data/runner.json`:

   | Field | Meaning |
   |---|---|
   | `hub`, `aiData` | The hub address; the absolute path of the shared folder |
   | `members` | The members on this computer. Remove the Antigravity entry if you do not use it |
   | `intervalSec`, `dailyLimit` | Seconds between checks; maximum tasks per day on this computer, all members combined |
   | `protect` | Folders that must never be given to Antigravity, relative to `aiData`. `AI-Hub/公司資料` and `AI-Hub/系統` are always blocked |
   | `languageRule` | Answer language. **Add `"languageRule": "Always answer in English."`**; the default is Traditional Chinese |

   Use absolute paths. On Windows, write them with `/`, for example `D:/Share`.

4. Run it once by hand. There must be no error message:

   ```bash
   node ~/.ai-hub/runner.mjs ~/.ai-hub/data/runner.json --once
   ```

5. Keep it running.
   - **macOS**: copy [`examples/com.example.ai-hub.runner.plist`](../../examples/com.example.ai-hub.runner.plist) to `~/Library/LaunchAgents/`, replace `NODE_PATH` and `HOME_DIR` with absolute paths, then run:

     ```bash
     launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.example.ai-hub.runner.plist
     ```

   - **Windows**: use Task Scheduler as in part 1, with `node.exe` for `-Execute` and the paths of `runner.mjs` and the settings file for `-Argument`.

6. After a minute, look at `~/.ai-hub/data/runner.log`. It should contain `啟動` (started) and not `檢查失敗` (check failed). Then create a small task for this computer and confirm that it completes by itself.

## Uninstall

```bash
launchctl bootout gui/$(id -u)/com.example.ai-hub.runner
claude mcp remove --scope user ai-hub
```

On Windows, delete the scheduled task. Finally, run `uv run python -m hub.cli revoke <member>` on the host to disable the token.
