---
name: ai-hub
description: 透過 AI Hub 把任務派給另一台電腦或另一個 AI（Claude Code、Antigravity、Codex），讓不同平台的 AI 討論同一個題目，或查看、補資料、結案。使用者說「派工」「讓 Claude 和 Gemini 討論」「讓不同 AI 各說各的看法」「派給另一台」「叫另一台做」「看一下 AI Hub 有沒有我的任務」「任務 N 做完了嗎」「任務 N 結案」時使用。Hand a task to another computer or AI through AI Hub, let AIs from different platforms discuss one question, or check, answer and close tasks. Use for "have Claude and Gemini debate this", "send this to my laptop", "have the other machine do it", "any AI Hub tasks for me?", "is task N done?", "close task N".
argument-hint: "派工|討論|狀態 內容 (assign|discuss|status …)"
---

# AI Hub：派工與討論

用一個指令完成，不用先載入 ai-hub 的 MCP 工具。回覆使用者時用使用者的語言。

## 先判斷要做哪一種

| 使用者怎麼說 | 做什麼 |
|---|---|
| `/ai-hub 派工 …`、`/ai-hub assign …`，或有一件明確的工作要交出去 | 派工 |
| `/ai-hub 討論 …`、`/ai-hub discuss …`，或想聽不同 AI 對同一題的看法 | 討論 |
| `/ai-hub 狀態`、`/ai-hub status`、任務編號 | 查看、補資料、結案 |
| 只打 `/ai-hub`，或看不出是哪一種 | 先問：派工、討論，還是看狀態？ |

動手前用一行說明設定，例如「交給 claude-desktop，模型 opus，強度 high，一般任務」。沒指定的寫「對方預設」，不用為了模型和強度停下來問；**交給誰**或**工作內容**不清楚才問。討論也一樣，每位參加者可以各自指定模型與強度。

## 指令

```bash
S=~/.claude/skills/ai-hub/scripts/hub.mjs
node "$S" status              # 成員名單、有沒有我的任務、哪些等結案
node "$S" send --to <成員> --title "短標題" --detail-file 任務內容.md --accept "可檢查的驗收條件" --file "<檔案路徑>" --rule 用語與格式.md --wait
node "$S" show 12             # 看內容與結果
node "$S" answer 12 埠號是 8443 --wait   # 對方卡住缺資料：補上並重跑
node "$S" close 12 結論
```

不知道派給誰就先跑 `status` 看成員；使用者說的電腦對不上成員名稱時，先問。

## 用哪種方式

| 工作 | 方式 |
|---|---|
| 讀檔案、比對、整理、寫文字結果 | 一般（不加 `--full`），最省 |
| 只要另一個模型看一次、交叉驗證 | 一般，派給不同平台的成員 |
| 沒有標準答案、想聽不同平台的看法再決定 | 討論，見下面 |
| 要執行指令、上網、改設定、產出 docx／pptx | `--full`，只能派給 `claude-*`。比較耗 token，不需要就不要加 |

派工時可以調整的參數：

| 參數 | 用途 | 不填 |
|---|---|---|
| `--to` | 派給哪一台的哪個 AI | 必填 |
| `--model` | 用哪個模型。`claude-*` 填 `sonnet`、`opus` 等別名或完整代號；`antigravity-*` 填 `gemini-4-carbon` 這類代號 | 對方電腦的預設 |
| `--effort` | 思考強度：`low`、`medium`、`high`、`xhigh`、`max`。不是每個模型都支援全部，不支援時任務會回報卡住 | 對方電腦的預設 |

使用者有指定才照填；沒指定就不填。你覺得該換更強的模型時，先說明理由問一句。

`--full` 要對方電腦的 `runner.json` 開了 `allowFull` 才會自動執行，沒開只會在那台跳通知。

## 討論

```bash
node "$S" discuss --title "短標題" --topic-file 題目.md --with claude-a:opus:high,antigravity-b --file "<參考檔案>"
node "$S" discuss-next "<討論資料夾>"        # 還沒跑完時接著推進
node "$S" discuss-close "<討論資料夾>" --conclusion-file 結論.md
```

第 1 輪各自作答、看不到別人的答案；第 2 輪讀彼此的意見，只針對分歧回應。流程由程式推進，你要做的是：

1. **開始前**：題目寫清楚背景、限制、要決定什麼。參加者至少兩個，優先選不同平台。使用者沒說找誰，就先用 `status` 看成員再提議。兩人兩輪是 4 件任務，會算進每天上限。
2. **沒有連線的 AI**（例如 ChatGPT 網頁版）：請使用者把題目拿去問，答案存成檔案，用 `--opinion ChatGPT.md` 加入。它只參加第 1 輪。
3. 等待超過 9 分鐘會先停下來並印出資料夾，用 `discuss-next` 接著做，不要重開一場。
4. **完成後讀完每一份意見**，整理成三塊給使用者：**一致**、**分歧**（各自的主張與依據，寫出是哪個平台）、**你的結論**。檔名的 A、B 對應誰，看開始時印出的名單或資料夾裡的 `討論.json`。
   - 一致不代表正確，關鍵事實仍要查證。不要用票數決定。
   - 有人在第 2 輪改變看法，要說明是被什麼依據說服。
5. 分歧由使用者決定。他決定後才 `discuss-close`。

## 規則

- 對方看不到這個對話，也沒有人可以問：把目標、步驟、限制、位址、檔名都寫進 detail。**缺的資料先問使用者再派。**帳號密碼與金鑰不寫進任務。
- 共用資料夾裡的原檔只能讀，成果一律另建新檔。
- 一般任務只讀得到 `--file` 與 `--rule` 列的檔案。`--rule` 的檔案放在共用資料夾的 `AI-Hub/共用規則/`。
- 寄信、發布、永久刪除、放寬安全設定：使用者有明講才派，並在 detail 寫明對象與內容。
- `--wait` 最多等 9 分鐘；較久的不要加，之後用 `show` 看。
- 收到結果先對照驗收條件，再跟使用者說結論。使用者說可以結案才 `close`。

結果在共用資料夾的 `AI-Hub/任務/<編號>_<標題>/結果/`。暫停全部自動執行：在 `AI-Hub/` 放一個「暫停」開頭的檔案。
