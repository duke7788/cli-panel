# cli-panel

[English](README.md) | **繁體中文**

Claude Code 的 mod：在輸入框上方顯示 Codex（GPT）與 Antigravity（agy）的額度圓環狀態列，側邊面板可查看工作狀態與額度，並切換兩家的模型、推理深度，以及 Antigravity 的 Orchestrator 決策／執行模型。

> 主要針對 Claude 桌面版設計；在終端機的 Claude Code 也能使用，但畫面較簡化（見「功能」）。

## 畫面

輸入框上方的狀態列：

![狀態列](docs/images/status-bar.jpg)

側邊面板，每家一張卡片：

<p>
  <img src="docs/images/side-panel-codex.jpg" alt="Codex 卡片" width="49%">
  <img src="docs/images/side-panel-agy.jpg" alt="Antigravity 卡片" width="49%">
</p>

點近期任務開啟的任務紀錄：

![任務紀錄](docs/images/task-log.jpg)

## 功能

- 有安裝的才顯示：偵測到 `~/.codex` 才顯示 Codex，偵測到 `%LOCALAPPDATA%\agy\bin\agy.exe` 才顯示 Antigravity。
- 側邊面板每家都有「使用」開關，關掉的那家不檢查、不讀檔、不跑程式，設定會保留到之後的對話。
- 輸入 `/cli-panel` 叫出狀態列；Claude 執行 `codex exec` 或 `agy -p` 時也會自動顯示。
- 工作中顯示已執行的分:秒，讀兩家的紀錄檔判斷，背景執行、終端機或其他對話裡跑的都看得到；Codex 開出的子代理不另外計時，一律從主任務開始算。Codex 任務被中途停止、紀錄檔沒寫到結束時，系統裡找不到 `codex.exe` 就直接顯示已停止（約 5 秒內），不用等 30 分鐘。
- 沒登入時明確標示：狀態列那一家改成紅字「未登入」與登入指令，側邊面板卡片標題下方寫出登入方法。判斷時機和額度相同（打開狀態列、按 ↻、任務結束時），Codex 看額度查詢是否要求登入，Antigravity 在查不到額度時跑 `agy login --status`；Claude 交辦的 `codex exec`、`agy -p` 因沒登入而中止時另外跳出提示。登入後按 ↻ 重新整理就會清掉。
- 側邊面板每家卡片依序分成狀態、額度、近期任務、設定四區；近期任務列出最近 3 個：交辦內容的第一行、開始時間與用時（或工作中）。
- 近期任務裡工作中的那一筆前面有轉圈圖示，下面多一行大概進度：Codex 是它最新一則進度說明，Antigravity 是已回應幾次。
- 點近期任務會開啟「任務紀錄」面板：Codex 列出完整交辦內容、每則進度說明、直接編輯過的檔案（用指令寫入的不算）與執行過幾個指令；Antigravity 的對話內容格式沒有公開，只顯示基本資料與接續對話的 `agy -r` 指令。
- 額度與模型清單不定時查：打開狀態列時查一次，任務結束時再查一次額度；Codex 工作中另外從對話紀錄讀每輪寫入的最新額度（agy 沒有寫在本機，工作中不更新）；額度的重置時間一到，畫面會先顯示為已恢復。覺得數字舊了按 ↻ 重新整理。
- 側邊面板最上方左邊顯示 cli-panel 自己的版本；GitHub 上有新版時出現「更新到 x.y.z」按鈕，用目前的 Claude 執行 `claude plugin marketplace update local-mods` 與 `claude plugin update cli-panel@local-mods`（外掛資料夾是 git 資料夾時先 `git pull --ff-only`），完成後執行 `/reload-plugins` 或開新對話套用。
- 卡片顯示兩家的版本：Codex 有新版時出現「更新到 x.y.z」按鈕，用 `npm install -g @openai/codex@latest` 更新（Codex 工作中不能按）；Antigravity 會自己在背景更新，只顯示版本。最新版本在打開狀態列、按 ↻ 時向 npm 查詢。
- 查詢額度與狀態時只讀不寫；在側邊面板切換模型或推理深度時，才會寫入 `~/.codex/config.toml` 或 `~/.gemini/antigravity-cli/settings.json`，寫入前會把上一版備份成同資料夾的 `.bak-cli-panel` 檔。
- 目前只支援 Windows：Antigravity 的偵測與 Codex 的額度查詢都依賴 Windows 的路徑與 PowerShell。
- 介面有繁體中文與英文：第一次使用時依 Windows 的顯示語言決定（中文就用中文，其他語言或讀不到時用英文），側邊面板最下方「cli-panel 設定」卡片裡的「語言」選單可以切換，設定會保留到之後的對話。
- 主要針對桌面版設計，終端機也能使用：終端機畫不出圖形，圓環改成額度文字，狀態列的按鈕改成「重整 設定 關閉」。

## 安裝

在終端機的 Claude Code 輸入：

```
/plugin install cli-panel --marketplace duke7788/cli-panel
```

詢問 `Add marketplace?` 時輸入 `y`，接著選安裝範圍（第一個是使用者範圍），按 Enter。

從命令列安裝：

```
claude plugin install cli-panel --marketplace duke7788/cli-panel
```

在 Claude 桌面版（不能用 `/plugin` 時）：按輸入框旁的 +，選 Plugins，用 Add marketplace 加入 `duke7788/cli-panel`，再按 Add plugin。

## 選用：建議加到 CLAUDE.md 的規則

Claude 執行 `codex exec` 或 `agy -p` 時，cli-panel 的狀態列會自動出現。不過 Claude 預設不會主動把任務交給 Codex 或 Antigravity，需要先把下面的規則加到 `~/.claude/CLAUDE.md`（全部專案適用）或專案的 `CLAUDE.md`，Claude 才知道什麼時候交派、怎麼交派。只挑需要的段落加入也可以。

```markdown
### 任務交給 Codex／GPT 執行

* **觸發**：使用者說把任務交給 GPT 或 Codex 執行時，透過 Codex CLI（`codex exec`）請 Codex 執行。
* **執行方式**：非 git 資料夾加 `--skip-git-repo-check`；要寫入檔案（例如圖片）時明確加上 `--sandbox workspace-write`，否則預設唯讀，Codex 存檔會被拒而反覆重試。目前 shell 找不到 `codex` 時，先重新載入 PATH。
* **模型設定**：維持 `~/.codex/config.toml` 的預設模型、推理強度與速度等級，不自行加參數調低。

### 任務交給 Gemini／agy 執行

* **觸發**：使用者說把任務交給 Gemini 或 agy 時，透過 Antigravity CLI 無頭模式（`agy -p "<提示>"`）請 agy 執行。
* **執行方式**：Windows 上 `agy` 安裝在 `%LOCALAPPDATA%\agy\bin`；目前 shell 找不到 `agy` 時，先重新載入 PATH。交給 agy 完整任務，讓它用自己的工具做完再讀回結果。任務常超過 2 分鐘，指令逾時要設長（例如 5 分鐘），並加 `--print-timeout 300s` 避免卡住。
* **條款界線**：遵守 Antigravity 服務條款，不取用或轉用 agy 的登入憑證、不修改或繞過 agy，也不關掉它的工具、只把它當純模型逐輪呼叫；不加 `--dangerously-skip-permissions`。
* **模型設定**：維持 agy 預設的模型與推理強度，不自行加 `--model`、`--effort` 參數調低。

### 製圖（選用，依個人偏好調整）

* **分工**：使用者要求製圖時，預設交給 Codex；指定 agy 或 Gemini 時交給 agy，指定 Codex 或 GPT 時交給 Codex。
* **輸出位置**：在提示中指定位於目前工作資料夾內的輸出路徑。
* **存檔權限**：Codex 要加 `--sandbox workspace-write`；agy 不需額外加權限參數。
```

cli-panel 本身不需要寫進 CLAUDE.md：裝好後狀態列會在 Claude 執行 `codex exec` 或 `agy -p` 時自動出現，不用 Claude 另外操作。
