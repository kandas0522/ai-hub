# AI Hub：讓不同電腦、不同平台的 AI 自動轉交工作、互相討論

**繁體中文** | [English](README.en.md)

你可能有一台公司電腦、一台筆電，上面各有自己的 Claude Code 或 Antigravity。它們的帳號、記憶和對話都不相通，想把工作從這台交給那台，只能自己複製貼上。

AI Hub 有兩種用法。

## 用法一：指派任務

把工作**自動轉交**給另一台。你跟其中一個 AI 說「把這件事交給另一台」，另一台的 AI 會自動領取、做完、存檔並回報，不用再去那台電腦叫它。派工時還可以選**交給誰、用哪個模型、思考強度多高**。

```text
你（在筆電的 Claude Code）：
  派給 claude-desktop，用 opus、思考強度 high：比對這兩份規格表，列出不一致的項目。
  完成標準：每一條都附檔名與頁次。

（桌機的 Claude 自動領取、執行、回報，筆電跳出通知）

你：看一下結果，沒問題就結案。
```

## 用法二：互相討論

沒有標準答案的事，讓**不同平台的 AI 各說各的**，再針對分歧回應，最後由你決定。

```text
你：讓 claude-desktop 和 antigravity-laptop 討論：
  新系統要自己架還是用雲端服務？

（第 1 輪：各自作答，看不到對方的答案）
（第 2 輪：讀彼此的意見，只針對分歧回應）

Claude：一致的有三點，分歧有一點，雙方依據如下……我的結論是……

你：決定採用哪一個。
```

| 平台 | 怎麼參加 | 狀態 |
|---|---|---|
| Claude（Claude Code） | 自動 | 已實測 |
| Google Gemini（Antigravity） | 自動 | 已實測 |
| ChatGPT（Codex CLI） | 自動 | **實驗性：照官方文件寫，作者沒有帳號可測，[歡迎幫忙測試](https://github.com/kandas0522/ai-hub/issues)** |
| 其他，例如 ChatGPT 網頁版 | 把回答存成檔案加進討論，只參加第 1 輪 | 流程有自動測試 |

## 它怎麼運作

```mermaid
flowchart TB
  YOU(["你"]) --> CHAT["Claude Code 對話<br/>（任一台電腦）"]
  CHAT -- "開任務、驗收結案" --> HUB[("AI Hub<br/>任務單")]
  HUB -- "有任務才領取" --> RA
  HUB -- "有任務才領取" --> RB
  subgraph A["電腦 A（兼主機）"]
    RA["背景小工具"] -- "啟動" --> AA["Claude／Antigravity"]
  end
  subgraph B["電腦 B"]
    RB["背景小工具"] -- "啟動" --> AB["Claude／Antigravity"]
  end
  AA -. "成果由小工具存檔" .-> FS[["共用資料夾（NAS 或同步硬碟）"]]
  AB -. "成果由小工具存檔" .-> FS
```

一件任務的過程：

```mermaid
sequenceDiagram
  participant O as 開單的 AI
  participant H as AI Hub
  participant R as 對方的小工具
  participant W as 對方的 AI
  O->>H: 開任務（目標、驗收條件、檔案）
  loop 每 30～60 秒，不用 token
    R->>H: 有我的任務嗎？
  end
  H-->>R: 有一件
  R->>H: 領取（只有一個人領得到）
  R->>W: 任務單＋複製好的檔案
  W-->>R: 成果
  R->>H: 存檔並回報完成
  H-->>O: 等你驗收
  O->>H: 結案並寫下結論
```

| 部分 | 做什麼 |
|---|---|
| **AI Hub 伺服器**（`hub/`） | 保管任務、留言和結論，用金鑰認人，決定誰能看、誰能改 |
| **背景小工具**（`runner/`） | 定時檢查，有任務才啟動 AI；領取、複製檔案、存檔、回報都由它做 |
| **派工 Skill**（`skill/ai-hub/`） | 讓 Claude Code 聽懂「派給另一台」，一個指令完成開單、放檔案、等結果；也負責推進討論 |
| **Antigravity 橋接**（`antigravity/`，選用） | 預設用唯讀權限呼叫 `agy` 指令，也可以改開在 App 裡 |
| **Codex 串接**（在 `runner/` 裡，選用、實驗性） | 用唯讀沙箱呼叫 `codex exec` |

## 為什麼這樣設計

- **檢查不花 token。** 讓 Claude 自己定時去看有沒有任務，一般設定實測一次要 19.6 萬～27.1 萬 token；由程式檢查是 0。
- **不會搶到同一件。** 領取時資料庫先上鎖，同時搶也只有一個成功。
- **過程看得到。** Claude 的每件任務都是一個有名稱的對話（「派工 12 比對規格表」），可以打開看，也可以接著問。
- **一般任務權限很小。** AI 只看得到任務單和指定的檔案，拿不到金鑰，不能執行指令或上網。
- **要執行指令的任務預設不會自動做。** 你在那台電腦打開 `allowFull` 才會。
- **有上限。** 一次一件、每天件數上限、一般任務最多試 2 次、逾時會中止。
- **隨時能停。** 在 `AI-Hub` 資料夾放一個檔名以「暫停」開頭的檔案，所有電腦都會停。

完整取捨見 [設計說明](docs/設計說明.md)，數字怎麼來的見 [實測紀錄](docs/實測紀錄.md)。

## 適合與不適合

| 適合 | 不適合 |
|---|---|
| 文件比對、逐條核對、摘要、第二意見 | 多人共用一套，成員之間互不信任的環境 |
| 自己的兩台以上電腦互相派工 | 需要你隨時在旁邊決定方向的工作 |
| 執行指令、上網、產出 Word 或 PowerPoint（要打開 `allowFull`） | 付款、輸入密碼（一律不做） |
| 聽不同平台的看法再做決定 | 用 AI 投票代替查證（多數一致也可能一起錯） |
| 想留下誰做了什麼、結論是什麼 | |

只有一台電腦、只是想讓 Claude 馬上叫 Antigravity 做事，直接呼叫 `agy` 會比較簡單，不需要這一套。

## 需要準備

- 一台常開的電腦當主機。
- [uv](https://docs.astral.sh/uv/)（會自動準備 Python 3.12）與 Node.js。
- 已登入的 Claude Code CLI；Antigravity 的 `agy` CLI 與 OpenAI 的 Codex CLI 可裝可不裝。
- 兩台以上才需要：[Tailscale](https://tailscale.com/)，以及一個每台都看得到的共用資料夾（NAS、Synology Drive 等）。

每個人都用**自己的電腦、帳號和金鑰**架一套。這個專案不提供代管服務，也不需要連到作者的主機。

## 五分鐘先在一台電腦上試

```bash
git clone https://github.com/kandas0522/ai-hub.git
cd ai-hub
uv sync
mkdir -p data
echo '{"port": 9487, "allowed_hosts": ["127.0.0.1:9487"], "backup_dir": "data/backup"}' > data/config.json
uv run python -m hub.cli member claude-a
uv run python -m hub.cli serve
```

另開一個終端機。金鑰會直接寫進 Claude Code 的設定，不會顯示出來：

```bash
cd ai-hub
T=$(uv run python -m hub.cli token claude-a)
claude mcp add --scope user --transport http ai-hub http://127.0.0.1:9487/mcp --header "Authorization: Bearer $T" >/dev/null
claude mcp list
```

看到 `ai-hub` 已連線後，開一個新對話說「呼叫 ai-hub 的 hub_status」。

要接上第二台電腦、開機自動執行、自動接任務，請看 **[安裝說明](docs/安裝說明.md)**。

## 文件

- [安裝說明](docs/安裝說明.md)：主機、其他電腦、自動接任務，附可以直接貼給 Claude Code 的指示
- [使用說明](docs/使用說明.md)：平常怎麼說、怎麼選模型與思考強度、怎麼開討論、出問題怎麼查
- [設計說明](docs/設計說明.md)：每個決定的理由與安全界線
- [實測紀錄](docs/實測紀錄.md)：測過什麼、數字多少、還沒測什麼
- [更新紀錄](CHANGELOG.md)：每一版改了什麼、升級要注意什麼

## 安全提醒

- **不要把伺服器直接開到公網。** 它只聽 `127.0.0.1`，跨電腦請走 Tailscale 這類私人網路。
- **打開 `allowFull` 前先想清楚。** 之後任何一個成員派來的任務，都可以在那台電腦執行指令。只在你信任所有成員時打開。
- **所有成員都看得到所有任務。** 不要把不能給其中一台看的內容寫進任務。
- **金鑰以明文存在各台電腦的 AI 設定檔**（`~/.claude.json` 等）。電腦遺失時，在主機執行 `revoke` 停用。
- **任務內容會送到執行它的平台**（Anthropic、Google 或 OpenAI）；討論會把每位參加者的意見送給其他平台。 工作上的資料能不能這樣處理，請先確認公司規定。
- **Antigravity 的禁讀是黑名單**，不在名單上的資料夾仍可能讀得到，細節見設計說明。
- 用訂閱帳號自動執行 AI，請自行確認各服務當時的使用條款與額度計算方式。

## 目前狀態

個人專案，版本 0.4.1，在一台 Windows 主機加一台 Mac 上使用中。**還沒有第三者照說明從頭安裝過**，遇到問題歡迎開 Issue。

## 授權

[MIT](LICENSE)。本專案與 Anthropic、Google、OpenAI、Tailscale 沒有隸屬關係。
