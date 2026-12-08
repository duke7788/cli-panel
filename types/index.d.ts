export type ModelOption = { slug: string; efforts: string[] }

// 一個額度視窗：Plus 有 5 小時與每週兩個，Pro 只有每週
export type QuotaWindow = { usedPercent: number; windowMinutes: number | null; resetsAt: number | null }

export type CodexSnapshot = {
  // 有 ~/.codex 資料夾才算有裝 Codex；沒裝時面板與 HUD 都不顯示
  isInstalled: boolean
  isWorking: boolean
  // 這次任務的開始時間；HUD 每秒用它重算經過秒數，不用重讀檔案。閒置時是 null
  startedAt: number | null
  runSeconds: number | null
  lastWorkAt: number | null
  quotas: QuotaWindow[]
  quotaUpdatedAt: number | null
  model: string
  effort: string
  isFast: boolean
  models: ModelOption[]
  error: string | null
}

// agy usage 的一列：Gemini 或 Claude／GPT 模型的每週或 5 小時額度
export type AgyQuota = { label: string; remainingPercent: number; resetsAt: number | null }

export type AgySnapshot = {
  // 官方安裝位置有 agy.exe 才算有裝；沒裝時面板與 HUD 都不顯示
  isInstalled: boolean
  // 同時可能有好幾個 agy -p 在跑，用數量判斷工作中
  runningCount: number
  startedAt: number | null
  // 工作中已經過幾秒，HUD 每秒更新一次；閒置時是 null
  runSeconds: number | null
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
  // 沒設定 model 時，agy -p "/model" 回報的實際模型標籤
  defaultModel: string
  error: string | null
}

// 側邊面板的使用開關；關掉的那一家不檢查、不讀檔、不跑程式，HUD 也不顯示。另存一份在 $.store，下次對話沿用
export type EnabledTools = { codex: boolean; agy: boolean }

declare module 'claude-code' {
  interface PluginState {
    'cli-panel': {
      snapshot: Shaped<CodexSnapshot>
      isBandShown: boolean
      agySnapshot: Shaped<AgySnapshot>
      enabledTools: EnabledTools
      // 上次按重新整理（或打開狀態列時自動重讀）的時間，側邊面板顯示「更新於」
      refreshedAt: number | null
    }
  }
}
