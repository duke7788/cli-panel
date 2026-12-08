# cli-panel

Claude Code 的 mod：在輸入框上方顯示 Codex（GPT）與 Antigravity（agy）的額度圓環狀態列，側邊面板可查看工作狀態與額度，並切換兩家的模型、推理深度，以及 Antigravity 的 Orchestrator 決策／執行模型。

- 有安裝的才顯示：偵測到 `~/.codex` 才顯示 Codex，偵測到 `%LOCALAPPDATA%\agy\bin\agy.exe` 才顯示 Antigravity。
- 側邊面板每家都有「使用」開關，關掉的那家不檢查、不讀檔、不跑程式，設定會保留到之後的對話。
- 輸入 `/cli-panel` 叫出狀態列；Claude 執行 `codex exec` 或 `agy -p` 時也會自動顯示。
- 目前只在 Windows 上測試過。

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
