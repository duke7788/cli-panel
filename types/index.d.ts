export type ModelOption = { slug: string; efforts: string[] }

// 一個額度視窗：Plus 有 5 小時與每週兩個，Pro 只有每週
export type QuotaWindow = { usedPercent: number; windowMinutes: number | null; resetsAt: number | null }

// 側邊面板「近期任務」的一筆：Codex 是一個主任務紀錄檔（不含子代理），agy 是一次 agy -p
export type RecentTask = {
  // Codex 是紀錄檔路徑，agy 是對話編號（拿不到時用紀錄檔路徑）
  id: string
  // 交辦內容的第一行；讀不到時是空字串
  title: string
  startedAt: number
  // 工作中、或沒有結束就停了的是 null
  durationMs: number | null
  status: 'working' | 'done' | 'stopped'
}

export type CodexSnapshot = {
  // 有 ~/.codex 資料夾才算有裝 Codex；沒裝時面板與 HUD 都不顯示
  isInstalled: boolean
  isWorking: boolean
  // 這次任務的開始時間；經過時間由 hooks/elapsed.tsx 在畫面那端每秒自己算，狀態不必每秒變。閒置時是 null
  startedAt: number | null
  lastWorkAt: number | null
  quotas: QuotaWindow[]
  quotaUpdatedAt: number | null
  model: string
  effort: string
  isFast: boolean
  models: ModelOption[]
  // 最近 5 個任務，新的在前
  recentTasks: RecentTask[]
  // 已安裝的版本（npm 全域安裝的 @openai/codex）；不是用 npm 裝的讀不到，是空字串
  version: string
  // npm 上的最新版本；打開狀態列、按重新整理時查，查不到是空字串
  latestVersion: string
  // 沒登入：查額度時官方回要登入，或 Claude 交辦的 codex exec 回 Not logged in；下次查到額度才清掉
  signedOut: boolean
  error: string | null
}

// agy usage 的一列：Gemini 或 Claude／GPT 模型的每週或 5 小時額度
export type AgyQuota = { label: string; remainingPercent: number; resetsAt: number | null }

export type AgySnapshot = {
  // 官方安裝位置有 agy.exe 才算有裝；沒裝時面板與 HUD 都不顯示
  isInstalled: boolean
  // 有任何一個 agy -p 任務還在跑
  isWorking: boolean
  // 最新一個還在跑的任務的開始時間（和 Codex 相同）；經過時間由 hooks/elapsed.tsx 每秒自己算
  startedAt: number | null
  lastWorkAt: number | null
  quotas: AgyQuota[]
  quotaUpdatedAt: number | null
  // agy models 第二欄的標籤，例：Gemini 4 Hydrogen (Low)；推理深度包含在標籤裡
  models: string[]
  // settings.json 的 model 鍵；空字串代表沒設定，用 agy 預設
  model: string
  // settings.json 的 orchestrator.planner／executor（決策、執行模型的標籤）；空字串代表用 agy 預設
  planner: string
  executor: string
  // 官方模型說明頁列出可擔任決策、執行的模型名稱，預設的排第一；還沒抓到時是空陣列
  orchestratorModels: { planner: string[]; executor: string[] }
  // 官方模型說明頁讀到了卻看不懂（多半是改版），決策／執行選單沿用上次的清單
  orchestratorPageUnreadable: boolean
  // 沒設定 model 時，agy -p "/model" 回報的實際模型標籤
  defaultModel: string
  // 最近 5 次 agy -p，新的在前
  recentTasks: RecentTask[]
  // agy --version 的版本；agy 會自己在背景更新，面板只顯示
  version: string
  // 沒登入：查不到額度時 agy login --status 說沒登入，或 agy -p 因沒登入而中止；下次查到額度才清掉
  signedOut: boolean
  error: string | null
}

// 點近期任務開啟的「任務紀錄」面板內容；Codex 讀整個紀錄檔整理，agy 只有近期任務裡的基本資料
export type TaskRecord = {
  tool: 'codex' | 'agy'
  task: RecentTask
  // Codex 正在讀紀錄檔
  isLoading: boolean
  // 完整交辦內容（太長時截斷）
  prompt: string
  // Codex 寫給使用者的每一則進度說明，依時間排；最後一則通常是結束時的回覆
  messages: { at: number; text: string }[]
  // 改過的檔案路徑
  files: string[]
  commandCount: number
  error: string | null
}

// 工作中的簡要實況，只有側邊面板讀，變動時不會讓輸入框上方的狀態列重畫（重畫會讓按鈕閃動）
export type LiveStatus = {
  // Codex 最新一則進度說明的第一行；閒置或還沒寫說明時是空字串
  codexMessage: string
  // agy 這次任務已回應幾次（模型呼叫次數）；閒置時是 0
  agyReplies: number
}

// cli-panel 自己的版本，顯示在側邊面板最上方左邊
export type PanelVersion = {
  // 本機 .claude-plugin/plugin.json 的版本
  version: string
  // GitHub 上 main 分支的版本；打開狀態列、按重新整理時查，查不到是空字串
  latestVersion: string
  // 外掛資料夾是 git 資料夾（本機開發用）時，更新前先 git pull；從 GitHub 安裝的只跑 claude plugin update
  isGit: boolean
  // 正在 git pull
  isUpdating: boolean
}

// 側邊面板的使用開關；關掉的那一家不檢查、不讀檔、不跑程式，HUD 也不顯示。另存一份在 $.store，下次對話沿用
export type EnabledTools = { codex: boolean; agy: boolean }

// 介面語言：第一次依 Windows 顯示語言決定（中文以外都用英文），面板上可切換，另存一份在 $.store 沿用
export type UiLanguage = 'zh' | 'en'

declare module 'claude-code' {
  interface PluginState {
    'cli-panel': {
      snapshot: Shaped<CodexSnapshot>
      isBandShown: boolean
      agySnapshot: Shaped<AgySnapshot>
      enabledTools: EnabledTools
      // 正在全部重讀（按重新整理或打開狀態列時），側邊面板顯示「更新中…」
      isRefreshing: boolean
      liveStatus: LiveStatus
      taskRecord: TaskRecord | null
      // 正在用 npm 更新 Codex，面板顯示「更新中…」、不再顯示更新按鈕
      isUpdatingCodex: boolean
      panelVersion: PanelVersion
      language: UiLanguage
    }
  }
}
