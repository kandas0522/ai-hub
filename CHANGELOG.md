# 更新紀錄

[English](#english)

## 0.4.0（2026-12-23）

- **派工可選模型與思考強度**：任務新增 `model` 與 `effort`，不填就用對方電腦的預設。
- **新增討論**：不同平台各自作答，再針對分歧回應，最多兩輪，由你決定。
- **可接 ChatGPT（Codex CLI）**：實驗性，還沒用真的帳號測過。
- **新增派工 Skill**（`skill/ai-hub/`）：對 Claude Code 說「派給另一台」就能派工、補資料、看結果、結案。
- **Claude 任務改成看得到的對話**：可以打開看過程、接著問；停下來等你回答時會通知。
- **完整任務**：可執行指令、上網、產出 Word／PowerPoint。預設關閉，要在該電腦打開 `allowFull`。
- **Antigravity 可以開在 App 裡**：預設關閉，在成員加 `"app": true`。
- 卡住的任務補上資料後會重新執行，AI 看得到先前的留言。
- 任何成員都能結案，代結會註記。

升級要注意：

- **取消了資料分級。** `company` 與 `--company` 不再有作用，以前標為 `company` 的任務，升級後所有成員都看得到。不能公開給其他成員的，升級前先處理。這類任務的資料夾也改成和其他任務一樣放在 `任務/`，舊資料夾要自己搬。
- 以前的 `auto=false`（只通知）現在等同完整任務：沒開 `allowFull` 時行為不變，打開後會自動執行。
- 要先信任工作資料夾一次，見[安裝說明](docs/安裝說明.md)第三段第 4 步。
- 主機和每台電腦的 `runner.mjs`、`agy.mjs` 要一起更新。升級前先執行 `backup`。

## 0.2.0（2026-12-23）

第一個公開版本；同日加上英文說明與 `languageRule`。0.3.0 沒有公開發行。

---

<a id="english"></a>

# Changelog

## 0.4.0 (2026-12-23)

- **Choose the model and effort for each task** with the new `model` and `effort` fields. Leave them out to use the other computer's default.
- **Discussions**: different platforms answer separately, then respond to the disagreements, in two rounds at most. You decide.
- **ChatGPT through the Codex CLI**: experimental, not tested with a real account.
- **New handover skill** (`skill/ai-hub/`): tell Claude Code "send this to the other machine" to hand over work, supply missing information, see results and close tasks.
- **Claude tasks are now visible conversations.** You can open them, follow the work and continue. You are notified when one is waiting for your answer.
- **Full tasks** can run commands, use the web and produce Word or PowerPoint files. Off by default; turn on `allowFull` on that computer.
- **Antigravity can open tasks in its app.** Off by default; add `"app": true` to the member.
- A blocked task runs again after you supply the missing information, and the AI sees the earlier messages.
- Any member can close a task; closing for someone else is noted.

When upgrading:

- **Data classes are gone.** `company` and `--company` no longer have any effect, and tasks once marked `company` become visible to every member. Deal with any that other members must not see before you upgrade. Their folders are now expected in `任務/` like all others, so move the old ones yourself.
- The old `auto=false` ("notify only") now means a full task. With `allowFull` off it behaves as before; with it on, the task runs automatically.
- Trust the work folder once: [installation guide](docs/en/installation.md), part 3, step 4.
- Update the host and each computer's `runner.mjs` and `agy.mjs` together. Run `backup` first.

## 0.2.0 (2026-12-23)

First public version. English documentation and `languageRule` were added the same day. Version 0.3.0 was not released publicly.
