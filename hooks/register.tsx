import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { AgyQuota, AgySnapshot, CodexSnapshot, EnabledTools, LiveStatus, ModelOption, PanelVersion, QuotaWindow, RecentTask, TaskRecord, UiLanguage } from '../types'

// 介面語言：畫面讀 atom（切換時跟著重畫）；提示與錯誤訊息等畫面以外的文字讀 目前語言，開場、切換與每次繪製時同步
const 語言 = atom({ plugin: 'cli-panel', key: 'language' } as const, 'zh' as UiLanguage)
const 語言存放鍵 = 'language'
let 目前語言: UiLanguage = 'zh'

// 中英並排寫在用到的地方，依目前語言挑一個
export function 中英(中文: string, 英文: string): string {
  return 目前語言 === 'en' ? 英文 : 中文
}

const 面板 = 'cli-panel'
const 面板標題 = () => 中英('CLI 狀態', 'CLI Status')

// config.toml 沒寫模型或推理深度時的顯示字樣，也是面板選單裡「Codex 預設」那一項的值
const Codex預設 = '（預設）'

const 初始快照: CodexSnapshot = {
  isInstalled: false,
  isWorking: false,
  startedAt: null,
  lastWorkAt: null,
  quotas: [],
  quotaUpdatedAt: null,
  model: '',
  effort: '',
  isFast: false,
  models: [],
  recentTasks: [],
  version: '',
  latestVersion: '',
  signedOut: false,
  error: null,
}
// 欄位變動時換 shape 標籤，舊版存下的值會被當成初始值
const 快照 = atom({ plugin: 'cli-panel', key: 'snapshot' } as const, 初始快照, {
  shape: 'snapshot-8',
})

// 正在用 npm 更新 Codex
const 更新Codex中 = atom({ plugin: 'cli-panel', key: 'isUpdatingCodex' } as const, false)

// cli-panel 自己的版本與 GitHub 上的最新版本
const 面板版本 = atom({ plugin: 'cli-panel', key: 'panelVersion' } as const, {
  version: '',
  latestVersion: '',
  isGit: false,
  isUpdating: false,
} as PanelVersion)

// 工作中的簡要實況：Codex 最新進度說明、agy 已回應次數；另放一份，HUD 不讀它，有新進度時 HUD 才不會重畫
const 實況 = atom({ plugin: 'cli-panel', key: 'liveStatus' } as const, { codexMessage: '', agyReplies: 0 } as LiveStatus)

// 點近期任務開啟的任務紀錄面板與它顯示的內容
const 紀錄面板 = 'cli-panel-task'
const 任務紀錄 = atom({ plugin: 'cli-panel', key: 'taskRecord' } as const, null as TaskRecord | null)

// 正在全部重讀時，側邊面板最上方顯示「更新中…」
const 更新中 = atom({ plugin: 'cli-panel', key: 'isRefreshing' } as const, false)

// 輸入框上方橫列平常隱藏，/cli-panel 叫出、按「關閉」收起
const 顯示橫列 = atom({ plugin: 'cli-panel', key: 'isBandShown' } as const, false)

// 側邊面板的使用開關，預設兩家都開；開新對話時從 $.store 讀回上次的設定
const 啟用 = atom({ plugin: 'cli-panel', key: 'enabledTools' } as const, { codex: true, agy: true } as EnabledTools)
const 開關存放鍵 = 'enabledTools'

const 初始agy快照: AgySnapshot = {
  isInstalled: false,
  isWorking: false,
  startedAt: null,
  lastWorkAt: null,
  quotas: [],
  quotaUpdatedAt: null,
  models: [],
  model: '',
  planner: '',
  executor: '',
  orchestratorModels: { planner: [], executor: [] },
  orchestratorPageUnreadable: false,
  defaultModel: '',
  recentTasks: [],
  version: '',
  signedOut: false,
  error: null,
}
// 欄位變動時換 shape 標籤，舊版存下的值會被當成初始值
const agy快照 = atom({ plugin: 'cli-panel', key: 'agySnapshot' } as const, 初始agy快照, { shape: 'agy-12' })
// 上次從官方說明頁抓到的決策／執行清單存在 $.store，開新對話或斷網時沿用
const 協調清單存放鍵 = 'orchestratorModels'
// ===== 輸入框上方橫列的 HUD：GPT 與 AGY 兩個 LOGO，外圈顯示額度 =====

// 橫列、面板、文字版一律顯示剩餘額度
function 剩餘百分比(視窗: QuotaWindow): number {
  return Math.max(0, 100 - Math.round(視窗.usedPercent))
}

// 圖示用 60×60 的座標畫，橫列裡縮成 28×28（LOGO 約 14px）；上下半圈都從左側（9 點鐘）起點往右填
const 圖示大小 = 28
const 上半圈 = 'M4 30 A26 26 0 0 1 56 30'
const 下半圈 = 'M4 30 A26 26 0 0 0 56 30'
const 五小時色 = '#EF9F27'
const 每週色 = '#5DCAA5'
const 底軌色 = '#3a3a38'
const 閒置色 = '#888780'
const 工作色 = '#e8e6dc'

// GPT：六個圓角長條繞中心排成花形（自繪的近似 LOGO）
function GPT標誌(顏色: string): string {
  let 長條 = ''
  for (let 角度 = 0; 角度 < 360; 角度 += 60) {
    長條 += `<rect x="-5" y="-13" width="10" height="16" rx="5" transform="rotate(${角度})"/>`
  }
  return `<g transform="translate(30 30)" fill="none" stroke="${顏色}" stroke-width="3">${長條}</g>`
}

// AGY：上半實心、下方中空的拱形，兩腳向外撇（自繪的近似 LOGO）
function AGY標誌(顏色: string): string {
  return `<path transform="translate(30 30)" fill="${顏色}" d="M-12.5 11.5 C-8 7 -6.5 -12.5 0 -12.5 C6.5 -12.5 8 7 12.5 11.5 C13.5 12.5 12 13.5 10.5 12.8 C6 10 4.5 1 0 1 C-4.5 1 -6 10 -10.5 12.8 C-12 13.5 -13.5 12.5 -12.5 11.5 Z"/>`
}

// 一段弧線：先畫底軌，再依剩餘百分比畫填色；pathLength 設 100，dasharray 直接用百分比
function 弧線(路徑: string, 剩餘: number | null, 顏色: string): string {
  let 圖 = `<path d="${路徑}" fill="none" stroke="${底軌色}" stroke-width="6"/>`
  if (剩餘 !== null && 剩餘 > 0) {
    圖 += `<path d="${路徑}" fill="none" stroke="${顏色}" stroke-width="6" pathLength="100" stroke-dasharray="${剩餘} 100"/>`
  }
  return 圖
}

// 整圈：GPT Pro 以上只有每週額度，從 12 點鐘逆時針填（左右鏡射順時針的圓）
function 整圈(剩餘: number | null, 顏色: string): string {
  let 圖 = `<circle cx="30" cy="30" r="26" fill="none" stroke="${底軌色}" stroke-width="6"/>`
  if (剩餘 !== null && 剩餘 > 0) {
    圖 += `<circle cx="30" cy="30" r="26" fill="none" stroke="${顏色}" stroke-width="6" pathLength="100" stroke-dasharray="${剩餘} 100" transform="translate(60 0) scale(-1 1) rotate(-90 30 30)"/>`
  }
  return 圖
}

// 一家的圖示內容：外圈額度、中間 LOGO，說明文字給讀屏與沒有 Svg 的介面
type 圖示資料 = { 圓環: string; 標誌: string; 工作中: boolean; 說明: string[] }

export function GPT圖示資料(codex: CodexSnapshot): 圖示資料 {
  // 有 5 小時額度就上下分半（上 5 小時、下每週）；Pro 以上只有每週，畫整圈
  const 五小時 = codex.quotas.find(視窗 => 視窗.windowMinutes !== null && 視窗.windowMinutes < 1440)
  const 每週 = codex.quotas.find(視窗 => 視窗.windowMinutes !== null && 視窗.windowMinutes >= 1440)
  const 五小時剩餘 = 五小時 ? 剩餘百分比(五小時) : null
  const 每週剩餘 = 每週 ? 剩餘百分比(每週) : null

  const 說明: string[] = []
  // 說明不放經過時間：說明是圖示的屬性，每秒變動會讓桌面版重新載入圖示、LOGO 閃爍；時間只顯示在旁邊的文字
  if (codex.isWorking) 說明.push(中英('Codex 工作中', 'Codex working'))
  else 說明.push(中英('Codex 閒置', 'Codex idle'))
  if (五小時剩餘 !== null) 說明.push(中英(`5 小時額度剩 ${五小時剩餘}%`, `5h ${五小時剩餘}% left`))
  if (每週剩餘 !== null) 說明.push(中英(`每週額度剩 ${每週剩餘}%`, `weekly ${每週剩餘}% left`))

  return {
    圓環: 五小時 ? 弧線(上半圈, 五小時剩餘, 五小時色) + 弧線(下半圈, 每週剩餘, 每週色) : 整圈(每週剩餘, 每週色),
    標誌: GPT標誌(codex.isWorking ? 工作色 : 閒置色),
    工作中: codex.isWorking,
    說明,
  }
}

export function AGY圖示資料(agy: AgySnapshot): 圖示資料 {
  // 只看 Gemini 的額度，上 5 小時、下每週
  const 五小時剩餘 = agy.quotas.find(額度 => 額度.label === 'Gemini 5 小時')?.remainingPercent ?? null
  const 每週剩餘 = agy.quotas.find(額度 => 額度.label === 'Gemini 每週')?.remainingPercent ?? null
  const 工作中 = agy.isWorking

  // 說明不放經過時間，理由同 GPT
  const 說明 = [工作中 ? 中英('Antigravity 工作中', 'Antigravity working') : 中英('Antigravity 閒置', 'Antigravity idle')]
  if (五小時剩餘 !== null) 說明.push(中英(`Gemini 5 小時額度剩 ${五小時剩餘}%`, `Gemini 5h ${五小時剩餘}% left`))
  if (每週剩餘 !== null) 說明.push(中英(`Gemini 每週額度剩 ${每週剩餘}%`, `Gemini weekly ${每週剩餘}% left`))

  return {
    圓環: 弧線(上半圈, 五小時剩餘, 五小時色) + 弧線(下半圈, 每週剩餘, 每週色),
    標誌: AGY標誌(工作中 ? 工作色 : 閒置色),
    工作中,
    說明,
  }
}

// 一個圖示：工作中 LOGO 變亮並慢慢明暗起伏，閒置時是灰色
function 額度圖示(大小: number, 資料: 圖示資料): string {
  const 呼吸 = 資料.工作中 ? '<animate attributeName="opacity" values="0.4;1;0.4" dur="1.8s" repeatCount="indefinite"/>' : ''
  return `<svg x="0" y="0" width="${大小}" height="${大小}" viewBox="0 0 60 60">${資料.圓環}<g>${資料.標誌}${呼吸}</g></svg>`
}

// 外掛拿不到 Claude 的深淺主題，改由 SVG 自己看系統偏好：淺色時把淺色 LOGO、深色底軌換成對比夠的顏色
const 淺色主題配色 =
  '<style>@media (prefers-color-scheme: light){' +
  '[stroke="#3a3a38"]{stroke:#d3d1c7}' +
  '[stroke="#e8e6dc"]{stroke:#3d3d3a}' +
  '[fill="#e8e6dc"]{fill:#3d3d3a}' +
  '[stroke="#EF9F27"]{stroke:#BA7517}' +
  '[stroke="#5DCAA5"]{stroke:#1D9E75}' +
  '}</style>'

// 近期任務裡工作中那一筆前面的讀取圖示：底圈加上四分之一圈的綠色弧線，每秒順時針轉一圈
const 轉圈大小 = 12
const 轉圈圖示 =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="${轉圈大小}" height="${轉圈大小}">${淺色主題配色}` +
  `<circle cx="8" cy="8" r="6" fill="none" stroke="${底軌色}" stroke-width="2.5"/>` +
  `<path d="M8 2 A6 6 0 0 1 14 8" fill="none" stroke="${每週色}" stroke-width="2.5" stroke-linecap="round">` +
  '<animateTransform attributeName="transform" type="rotate" from="0 8 8" to="360 8 8" dur="1s" repeatCount="indefinite"/></path></svg>'

// 面板卡片標題旁、HUD 每一段前面的單一圖示
export function 單一圖示圖(資料: 圖示資料, 大小: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${大小} ${大小}" width="${大小}" height="${大小}">${淺色主題配色}${額度圖示(大小, 資料)}</svg>`
}


// Codex 的代號改成和 agy 標籤一樣的寫法：去掉 -、每個英文字首字大寫，gpt 寫成 GPT，xhigh 寫成 XHigh
// 例：gpt-6.2-sol → GPT 6.2 Sol，ultra → Ultra
export function Codex顯示名稱(代號: string): string {
  if (代號 === Codex預設) return 中英(Codex預設, '(default)')
  const 各詞 = 代號.split('-')
  for (let i = 0; i < 各詞.length; i++) {
    const 詞 = 各詞[i] ?? ''
    if (詞 === 'gpt') 各詞[i] = 'GPT'
    else if (詞 === 'xhigh') 各詞[i] = 'XHigh'
    else 各詞[i] = 詞.charAt(0).toUpperCase() + 詞.slice(1)
  }
  return 各詞.join(' ')
}

// HUD 左側文字：有安裝的每一家各一段，順序和圖示一樣；閒置時顯示模型與推理深度，工作中顯示經過時間
// 種類決定這段前面畫哪一家的 LOGO；還沒讀到模型時主文字是空字串，只畫 LOGO
// 工作中帶開始時間：經過的分:秒由 elapsed.tsx 在畫面那端自己每秒更新
// 沒登入時主文字改成紅字「未登入」，副文字是登入指令（使用者選的：紅字取代模型名稱）
export type 左側段落 = { 種類: 'GPT' | 'AGY'; 主文字: string; 副文字: string; 工作中: boolean; 開始時間?: number | null; 未登入?: boolean }

export function 左側段落們(codex: CodexSnapshot, agy: AgySnapshot): 左側段落[] {
  const 段落: 左側段落[] = []

  if (codex.isInstalled) {
    if (codex.isWorking) {
      段落.push({ 種類: 'GPT', 主文字: 中英('Codex 工作中', 'Codex working'), 副文字: '', 工作中: true, 開始時間: codex.startedAt })
    } else if (codex.signedOut) {
      段落.push({ 種類: 'GPT', 主文字: 中英('Codex 未登入', 'Codex not signed in'), 副文字: 中英('執行 codex login', 'Run codex login'), 工作中: false, 未登入: true })
    } else {
      // 快速模式開著時接在推理深度後面
      const 深度 = Codex顯示名稱(codex.effort)
      段落.push({ 種類: 'GPT', 主文字: Codex顯示名稱(codex.model), 副文字: codex.isFast ? `${深度} · ${中英('快速', 'Fast')}` : 深度, 工作中: false })
    }
  }

  if (agy.isInstalled) {
    if (agy.isWorking) {
      段落.push({ 種類: 'AGY', 主文字: 中英('Agy 工作中', 'Agy working'), 副文字: '', 工作中: true, 開始時間: agy.startedAt })
    } else if (agy.signedOut) {
      段落.push({ 種類: 'AGY', 主文字: 中英('Agy 未登入', 'Agy not signed in'), 副文字: 中英('執行 agy login', 'Run agy login'), 工作中: false, 未登入: true })
    } else {
      // 沒設定模型時用 agy 回報的實際模型；也沒問到時至少標示用的是官方預設
      const 目前 = 拆解agy模型(agy.model || agy.defaultModel)
      段落.push({ 種類: 'AGY', 主文字: 目前.模型 || 中英('官方預設模型', 'Default model'), 副文字: 目前.深度, 工作中: false })
    }
  }

  return 段落
}

// ===== config.toml 讀寫（只動第一個 [區段] 之前的頂層設定） =====

function 切出頂層(設定文字: string): [string, string] {
  const 區段位置 = 設定文字.search(/^\s*\[/m)
  if (區段位置 < 0) return [設定文字, '']
  return [設定文字.slice(0, 區段位置), 設定文字.slice(區段位置)]
}

export function 讀取頂層設定(設定文字: string, 鍵: string): string | null {
  const [頂層] = 切出頂層(設定文字)
  const 結果 = 頂層.match(new RegExp(`^${鍵}\\s*=\\s*"([^"]*)"`, 'm'))
  return 結果?.[1] ?? null
}

// 值為 null 時刪除該行
export function 改寫頂層設定(設定文字: string, 鍵: string, 值: string | null): string {
  if (值 !== null && !/^[\w.-]+$/.test(值)) throw new Error(`${中英('不接受的設定值：', 'Value not accepted: ')}${值}`)
  const [頂層, 其餘] = 切出頂層(設定文字)
  const 該行 = new RegExp(`^${鍵}\\s*=.*(\\r?\\n)?`, 'm')
  const 換行 = 設定文字.includes('\r\n') ? '\r\n' : '\n'
  let 新頂層 = 頂層

  if (該行.test(頂層)) {
    新頂層 = 頂層.replace(該行, 值 === null ? '' : `${鍵} = "${值}"${換行}`)
  } else if (值 !== null) {
    新頂層 = `${鍵} = "${值}"${換行}` + 頂層
  }

  return 新頂層 + 其餘
}

// ===== Codex 對話紀錄（rollout jsonl）尾段解析 =====

export type 紀錄摘要 = {
  開始時間: number | null
  結束時間: number | null
  最後時間: number | null
  // Codex 最新一則寫給使用者的進度說明（AgentMessage）的第一行，側邊面板工作中時顯示
  最新說明: string | null
  // 最後一筆 token_count 帶的額度與寫入時間：Codex 每次呼叫模型後寫入，工作中靠它更新額度
  額度: { 視窗: QuotaWindow[]; 更新於: number } | null
}

export function 解析紀錄尾段(尾段: string): 紀錄摘要 {
  const 摘要: 紀錄摘要 = { 開始時間: null, 結束時間: null, 最後時間: null, 最新說明: null, 額度: null }

  // 最後一筆的時間：Codex 寫檔時不會更新檔案修改時間（一直停在建檔時間），改用紀錄裡的時間判斷多久沒動靜
  const 時間位置 = 尾段.lastIndexOf('"timestamp":"')
  if (時間位置 >= 0) {
    const 起 = 時間位置 + 13
    const 最後時間 = Date.parse(尾段.slice(起, 尾段.indexOf('"', 起)))
    if (!Number.isNaN(最後時間)) 摘要.最後時間 = 最後時間
  }

  const 各行 = 尾段.split('\n')

  for (const 行 of 各行) {
    // 進度說明：item_completed 裡的 AgentMessage；只看行首，修改檔案的那種行很長
    const 行首 = 行.slice(0, 400)
    if (行首.includes('"type":"item_completed"') && 行首.includes('"type":"AgentMessage"')) {
      try {
        const 文字 = JSON.parse(行).payload?.item?.content?.[0]?.text
        if (typeof 文字 === 'string' && 第一行(文字)) 摘要.最新說明 = 第一行(文字)
      } catch {
        // 被切斷的行跳過
      }
      continue
    }

    // 額度：token_count 裡的 rate_limits，欄位和官方查詢相同，只是寫法是底線
    if (行首.includes('"type":"token_count"') && 行.includes('"rate_limits"')) {
      try {
        const 資料 = JSON.parse(行)
        const 時間 = Date.parse(資料.timestamp)
        const 額度資料 = 資料.payload?.rate_limits
        const 視窗: QuotaWindow[] = []
        for (const 項 of [額度資料?.primary, 額度資料?.secondary]) {
          if (!項 || typeof 項.used_percent !== 'number') continue
          視窗.push({ usedPercent: 項.used_percent, windowMinutes: 項.window_minutes ?? null, resetsAt: 項.resets_at ? 項.resets_at * 1000 : null })
        }
        // 短週期排前面：5 小時在前、每週在後
        視窗.sort((a, b) => (a.windowMinutes ?? Infinity) - (b.windowMinutes ?? Infinity))
        if (視窗.length && !Number.isNaN(時間)) 摘要.額度 = { 視窗, 更新於: 時間 }
      } catch {
        // 被切斷的行跳過
      }
      continue
    }

    const 是開始 = 行.includes('"type":"task_started"')
    const 是結束 = 行.includes('"type":"task_complete"') || 行.includes('"type":"turn_aborted"')
    if (!是開始 && !是結束) continue

    // 尾段第一行可能被切斷，解析失敗就跳過
    let 資料
    try {
      資料 = JSON.parse(行)
    } catch {
      continue
    }
    const 時間 = Date.parse(資料.timestamp)
    if (Number.isNaN(時間)) continue

    if (是開始) 摘要.開始時間 = 時間
    if (是結束) 摘要.結束時間 = 時間
  }

  return 摘要
}

// 交辦內容只留第一行，去掉 Markdown 標題的 #；例：「# 任務：實作快取」→「任務：實作快取」
function 第一行(文字: string): string {
  for (const 行 of 文字.split('\n')) {
    const 內容 = 行.replace(/^#+\s*/, '').trim()
    if (內容) return 內容
  }
  return ''
}

// 近期任務只顯示交辦內容的第一行
export function 找出交辦內容(檔頭: string): string {
  return 第一行(找出交辦全文(檔頭))
}

// 從紀錄檔檔頭找使用者交辦的內容：第一個 role 為 user 的訊息，跳過 Codex 自己塞的 AGENTS.md 與 <環境說明>
// 交辦內容通常在檔頭 200KB 左右（前面是系統提示與工具說明），整行解析失敗（被切斷）就當作找不到
function 找出交辦全文(檔頭: string): string {
  for (const 行 of 檔頭.split('\n')) {
    const 開頭 = 行.slice(0, 400)
    if (!開頭.includes('"type":"response_item"') || !開頭.includes('"role":"user"')) continue
    let 資料
    try {
      資料 = JSON.parse(行)
    } catch {
      continue
    }
    const 文字 = 資料.payload?.content?.[0]?.text
    if (typeof 文字 !== 'string' || 文字.startsWith('<') || 文字.startsWith('# AGENTS.md')) continue
    return 文字.trim()
  }
  return ''
}

// 任務紀錄面板：從整個紀錄檔整理出交辦內容、每則進度說明、改過的檔案與執行過幾個指令
// 只看 item_completed（完成的項目）；判斷種類只看行首，修改檔案那種行帶整段差異、很長
export function 解析任務紀錄(全文: string): { 交辦內容: string; 進度: { at: number; text: string }[]; 修改檔案: string[]; 指令數: number } {
  // 交辦內容太長時截斷，面板才不會拉得太長
  let 交辦內容 = 找出交辦全文(全文)
  if (交辦內容.length > 4000) 交辦內容 = 交辦內容.slice(0, 4000) + 中英('\n…（以下省略）', '\n… (truncated)')

  const 進度: { at: number; text: string }[] = []
  const 修改檔案: string[] = []
  let 指令數 = 0
  for (const 行 of 全文.split('\n')) {
    const 行首 = 行.slice(0, 400)
    if (!行首.includes('"type":"item_completed"')) continue

    if (行首.includes('"type":"CommandExecution"')) {
      指令數++
      continue
    }
    const 是說明 = 行首.includes('"type":"AgentMessage"')
    const 是改檔 = 行首.includes('"type":"FileChange"')
    if (!是說明 && !是改檔) continue

    // 分段讀檔時切斷的行解析失敗，跳過
    let 資料
    try {
      資料 = JSON.parse(行)
    } catch {
      continue
    }
    const 項目 = 資料.payload?.item

    if (是說明) {
      const 文字 = 項目?.content?.[0]?.text
      const 時間 = Date.parse(資料.timestamp)
      if (typeof 文字 === 'string' && 文字.trim() && !Number.isNaN(時間)) {
        進度.push({ at: 時間, text: 文字.trim().slice(0, 1500) })
      }
    } else {
      for (const 路徑 of Object.keys(項目?.changes ?? {})) {
        if (!修改檔案.includes(路徑)) 修改檔案.push(路徑)
      }
    }
  }

  // 說明太多時只留最後 40 則
  return { 交辦內容, 進度: 進度.slice(-40), 修改檔案, 指令數 }
}

// 紀錄檔名裡的本機建檔時間：rollout-2026-12-10T11-50-51-….jsonl
function 檔名時間(路徑: string): number | null {
  const 符合 = 路徑.match(/rollout-(\d{4})-(\d\d)-(\d\d)T(\d\d)-(\d\d)-(\d\d)/)
  if (!符合) return null
  return new Date(Number(符合[1]), Number(符合[2]) - 1, Number(符合[3]), Number(符合[4]), Number(符合[5]), Number(符合[6])).getTime()
}

// ===== 直接向官方查 Codex 額度 =====

// 對話紀錄裡的額度只在 Codex 呼叫後才寫、可能是舊的，一律改用 codex app-server 的 account/rateLimits/read 直接查
// app-server 的輸入一關就結束、來不及回答，$.process.run 送完輸入又會馬上關，所以用 PowerShell 開著輸入等回應
// shortcut: 只支援 Windows（靠 powershell.exe 與 cmd.exe），要支援 macOS／Linux 時改寫成 sh 版本
const Codex額度查詢腳本 = [
  "$env:Path = [Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')",
  '$p = New-Object System.Diagnostics.Process',
  "$p.StartInfo.FileName = 'cmd.exe'",
  "$p.StartInfo.Arguments = '/d /c codex app-server'",
  '$p.StartInfo.UseShellExecute = $false',
  '$p.StartInfo.RedirectStandardInput = $true',
  '$p.StartInfo.RedirectStandardOutput = $true',
  '$p.StartInfo.CreateNoWindow = $true',
  '[void]$p.Start()',
  `$p.StandardInput.WriteLine('{"id":1,"method":"initialize","params":{"clientInfo":{"name":"cli-panel","title":null,"version":"1"},"capabilities":null}}')`,
  `$p.StandardInput.WriteLine('{"method":"initialized"}')`,
  `$p.StandardInput.WriteLine('{"id":2,"method":"account/rateLimits/read","params":{"excludeResetCreditDetails":true}}')`,
  '$p.StandardInput.Flush()',
  // 讀到查詢的回應就關掉輸入，app-server 會自己結束；錯誤回應的 id 寫在最後（{"error":{…},"id":2}）
  `while ($null -ne ($line = $p.StandardOutput.ReadLine())) { if ($line -match '^\\{"id":2,|,"id":2\\}$') { $line; break } }`,
  '$p.StandardInput.Close()',
  '',
].join('\r\n')

// 把 account/rateLimits/read 的回應換成額度視窗；primary 與 secondary 都收：Plus 是 5 小時＋每週，Pro 只有每週
export function 解析Codex額度回應(輸出: string): QuotaWindow[] {
  const 回應行 = 輸出.split(/\r?\n/).find(行 => /^\{"id":2,|,"id":2\}$/.test(行))
  if (!回應行) throw new Error(中英('codex app-server 沒有回傳額度', 'codex app-server returned no usage'))
  const 回應 = JSON.parse(回應行)
  if (回應.error) throw new Error(`${中英('Codex 額度查詢失敗：', 'Codex usage query failed: ')}${回應.error.message ?? JSON.stringify(回應.error)}`)

  const 額度資料 = 回應.result?.rateLimits
  const 視窗: QuotaWindow[] = []
  for (const 項 of [額度資料?.primary, 額度資料?.secondary]) {
    if (!項 || typeof 項.usedPercent !== 'number') continue
    視窗.push({
      usedPercent: 項.usedPercent,
      windowMinutes: 項.windowDurationMins ?? null,
      resetsAt: 項.resetsAt ? 項.resetsAt * 1000 : null,
    })
  }
  // 短週期排前面：5 小時在前、每週在後
  視窗.sort((a, b) => (a.windowMinutes ?? Infinity) - (b.windowMinutes ?? Infinity))
  return 視窗
}

// Codex 沒登入：額度查詢回「codex account authentication required…」，codex exec 印「Error: Not logged in. Run `codex login`…」（codex-cli 0.179.0 實測）
export function 是Codex未登入(文字: string): boolean {
  return 文字.includes('codex account authentication required') || 文字.includes('Error: Not logged in. Run `codex login`')
}

// ===== 讀取 Codex 狀態 =====

async function 取得Codex資料夾($: EngineInterface): Promise<string> {
  const 自訂 = await $.env.get('CODEX_HOME')
  if (自訂) return 自訂.replace(/\\/g, '/')
  const 家目錄 = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''
  return `${家目錄.replace(/\\/g, '/')}/.codex`
}

async function 最後幾個子資料夾($: EngineInterface, 路徑: string, 數量: number): Promise<string[]> {
  const 清單 = await $.fs.list(路徑)
  const 名稱 = 清單.filter(項 => 項.kind === 'dir').map(項 => 項.name).sort()
  return 名稱.slice(-數量).map(名 => `${路徑}/${名}`)
}

async function 讀取模型清單($: EngineInterface, 資料夾: string): Promise<ModelOption[]> {
  const 內容 = JSON.parse(await $.fs.read(`${資料夾}/models_cache.json`))
  const 模型們 = 內容.models ?? []
  const 結果: ModelOption[] = []
  for (const 模型 of 模型們) {
    if (模型.visibility !== 'list') continue
    const 等級 = (模型.supported_reasoning_levels ?? []).map((項: { effort: string }) => 項.effort)
    結果.push({ slug: 模型.slug, efforts: 等級 })
  }
  return 結果
}

// 每個紀錄檔上次讀到的大小、修改時間與解析結果；重新載入 mod 時清空，最多重讀一次
const 紀錄快取 = new Map<string, { 大小: number; 修改時間: number; 摘要: 紀錄摘要 }>()
// 每個紀錄檔是不是 Codex 子代理的；重新載入 mod 時清空
const 子代理快取 = new Map<string, boolean>()
// 近期任務的交辦內容：每個紀錄檔只讀一次檔頭
const 交辦內容快取 = new Map<string, string>()
// 上次查 Codex 主程式還在不在的結果：tasklist 約 0.4 秒，工作中每秒輪詢時最多 5 秒問一次
let 行程檢查: { 時間: number; 還在: boolean } | null = null

// tasklist /FO CSV /NH 的輸出裡有沒有 Codex 主程式 codex.exe
// codex-windows-sandbox-service.exe、codex-command-runner-*.exe 是常駐的，不代表有任務在跑
export function 有Codex行程(輸出: string): boolean {
  for (const 行 of 輸出.split(/\r?\n/)) {
    if (行.toLowerCase().startsWith('"codex.exe",')) return true
  }
  return false
}

// 重置時間已過的額度當成已恢復：兩家都要下次查額度才知道新數字，先在畫面上顯示恢復
function 套用重置<T extends { resetsAt: number | null }>(額度們: T[], 現在: number, 恢復: (額度: T) => T): T[] {
  const 結果: T[] = []
  for (const 額度 of 額度們) {
    結果.push(額度.resetsAt !== null && 額度.resetsAt <= 現在 ? 恢復(額度) : 額度)
  }
  return 結果
}

// 完整：連設定檔與模型清單一起讀（打開狀態列、按重新整理時）；平常每秒或每 3 秒只看紀錄檔判斷工作狀態
// 查額度：直接向官方查額度，預設跟著完整；開新對話時不查，免得每次開場多等 2 秒
async function 輪詢($: EngineInterface, 完整: boolean, 查額度 = 完整): Promise<void> {
  // 側邊面板關掉 Codex 時什麼都不讀
  if (!(await read($, 啟用)).codex) return
  try {
    const 資料夾 = await 取得Codex資料夾($)
    const 現在 = await $.clock.now()

    // 這個函式工作中每秒都會跑：狀態只在內容真的變了才寫入，寫入會讓 HUD 與面板整個重畫，滑鼠底下的按鈕會閃動
    // 沒有 ~/.codex 就當成沒裝 Codex，面板與 HUD 都不顯示
    if (!(await $.fs.exists(資料夾))) {
      if ((await read($, 快照)).isInstalled) await update($, 快照, 舊 => ({ ...舊, isInstalled: false }))
      return
    }
    // 先標成有裝，後面讀取失敗時卡片仍會出現並顯示錯誤
    if (!(await read($, 快照)).isInstalled) await update($, 快照, 舊 => ({ ...舊, isInstalled: true }))

    // 設定檔：模型、推理深度、快速模式；只在完整重讀時讀，其他時候沿用上次的值
    // 設定檔與模型清單各自讀：其中一個讀不到就沿用上次的值、記下錯誤，不影響工作狀態與額度
    let 設定: { 模型: string; 推理深度: string; 快速模式: boolean } | null = null
    let 模型清單: ModelOption[] | null = null
    let 讀取錯誤: string | null = null
    if (完整) {
      try {
        // 還沒有 config.toml（剛裝好 Codex）時全部當成預設
        const 設定路徑 = `${資料夾}/config.toml`
        const 設定文字 = (await $.fs.exists(設定路徑)) ? await $.fs.read(設定路徑) : ''
        設定 = {
          模型: 讀取頂層設定(設定文字, 'model') ?? Codex預設,
          推理深度: 讀取頂層設定(設定文字, 'model_reasoning_effort') ?? Codex預設,
          快速模式: 讀取頂層設定(設定文字, 'service_tier') === 'priority',
        }
      } catch (錯誤) {
        讀取錯誤 = `${中英('讀不到 config.toml：', 'Cannot read config.toml: ')}${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}`
      }
      try {
        模型清單 = await 讀取模型清單($, 資料夾)
      } catch (錯誤) {
        讀取錯誤 = `${中英('讀不到模型清單：', 'Cannot read the model list: ')}${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}`
      }
    }

    // 已安裝的版本：讀 npm 全域安裝資料夾裡的 package.json，不用另外跑程式；不是用 npm 裝的讀不到，面板就不顯示更新
    let 安裝版本: string | null = null
    if (完整) 安裝版本 = await 讀取Codex版本($)

    // 對話紀錄：找最近兩天資料夾裡最新的幾個 rollout 檔
    // shortcut: 只看最新一年、最新一個月的最後兩天，跨月午夜前後幾分鐘可能漏看
    const 候選檔案: { 路徑: string; 修改時間: number; 大小: number }[] = []
    const 年 = await 最後幾個子資料夾($, `${資料夾}/sessions`, 1)
    const 月 = 年[0] ? await 最後幾個子資料夾($, 年[0], 1) : []
    const 日 = 月[0] ? await 最後幾個子資料夾($, 月[0], 2) : []
    for (const 日資料夾 of 日) {
      for (const 項 of await $.fs.list(日資料夾)) {
        if (項.kind === 'file' && 項.name.startsWith('rollout-') && 項.name.endsWith('.jsonl')) {
          候選檔案.push({ 路徑: `${日資料夾}/${項.name}`, 修改時間: 項.mtimeMs, 大小: 項.size })
        }
      }
    }
    候選檔案.sort((a, b) => b.修改時間 - a.修改時間)

    // Codex 的子代理（thread_spawn、guardian 審核）各有自己的紀錄檔，第一行寫著 "source":{"subagent"
    // 子代理在跑時主任務一定也在跑，只看主任務：否則經過時間會在主任務與子代理的開始時間之間來回跳，
    // 子代理檔一多也會把主任務擠出最新 20 個之外。是不是子代理建檔後不會變，每個檔案只讀一次檔頭
    const 主任務檔案: typeof 候選檔案 = []
    for (const 檔 of 候選檔案) {
      let 是子代理 = 子代理快取.get(檔.路徑)
      if (是子代理 === undefined) {
        const 第一行 = (await $.fs.read(檔.路徑, { offset: 0, length: 4096 })).split('\n')[0] ?? ''
        是子代理 = 第一行.includes('"source":{"subagent"')
        子代理快取.set(檔.路徑, 是子代理)
      }
      if (!是子代理) 主任務檔案.push(檔)
    }
    for (const 路徑 of 子代理快取.keys()) {
      if (!候選檔案.some(檔 => 檔.路徑 === 路徑)) 子代理快取.delete(路徑)
    }

    let 工作中 = false
    let 開始時間: number | null = null
    // 和經過時間同一個任務的最新進度說明
    let 最新說明 = ''
    let 最近活動: number | null = null
    // 所有紀錄檔裡寫入時間最新的額度
    let 紀錄額度: 紀錄摘要['額度'] = null
    const 近期任務: RecentTask[] = []
    const 尾段長度 = 262144
    // 看最新的 20 個：工作中的紀錄檔修改時間停在建檔時間，只看 5 個時，長任務會被後來開的新對話擠出去
    // 大小沒變的檔案沿用上次結果不重讀，多看幾個幾乎不多花時間
    const 這次看的檔案 = 主任務檔案.slice(0, 20)
    for (const 檔 of 這次看的檔案) {
      // 大小沒變就沿用上次的解析結果，不重讀檔案；Codex 寫檔時大小會變，修改時間不會
      let 摘要: 紀錄摘要
      const 上次 = 紀錄快取.get(檔.路徑)
      if (上次 && 上次.大小 === 檔.大小 && 上次.修改時間 === 檔.修改時間) {
        摘要 = 上次.摘要
      } else if (上次 && 檔.大小 > 上次.大小) {
        // 檔案變大：只讀新寫入的部分，和上次的結果合併（工作中每秒檢查時通常只有幾 KB）
        // 往回多讀 4KB，上次讀到一半的那一行才不會漏掉
        const 起點 = Math.max(上次.大小 - 4096, 檔.大小 - 尾段長度, 0)
        const 新增 = 解析紀錄尾段(await $.fs.read(檔.路徑, { offset: 起點, length: 檔.大小 - 起點 }))
        摘要 = {
          開始時間: 新增.開始時間 ?? 上次.摘要.開始時間,
          結束時間: 新增.結束時間 ?? 上次.摘要.結束時間,
          最後時間: 新增.最後時間 ?? 上次.摘要.最後時間,
          最新說明: 新增.最新說明 ?? 上次.摘要.最新說明,
          額度: 新增.額度 ?? 上次.摘要.額度,
        }
        紀錄快取.set(檔.路徑, { 大小: 檔.大小, 修改時間: 檔.修改時間, 摘要 })
      } else {
        const 起點 = Math.max(0, 檔.大小 - 尾段長度)
        const 尾段 = await $.fs.read(檔.路徑, { offset: 起點, length: 尾段長度 })
        摘要 = 解析紀錄尾段(尾段)
        // Codex 一次任務常寫超過 256KB，開始標記會被擠出尾段：沿用上次讀到的開始時間，第一次讀就到檔頭找
        // shortcut: 檔頭找到的是這個紀錄檔第一次開始的時間，互動式多輪對話的分鐘數會偏大
        if (摘要.開始時間 === null && 摘要.結束時間 === null) {
          摘要.開始時間 =
            上次?.摘要.開始時間 ?? 解析紀錄尾段(await $.fs.read(檔.路徑, { offset: 0, length: 65536 })).開始時間
        }
        紀錄快取.set(檔.路徑, { 大小: 檔.大小, 修改時間: 檔.修改時間, 摘要 })
      }
      // 比寫入時間挑最新的，不看檔案順序：舊對話被重新打開時，前面的檔案可能是舊數字
      if (摘要.額度 && (紀錄額度 === null || 摘要.額度.更新於 > 紀錄額度.更新於)) 紀錄額度 = 摘要.額度
      const 最後活動 = 摘要.最後時間 ?? 檔.修改時間
      // 下過指令的對話才算「上次工作」（和 agy 相同）；只開著 Codex 沒下指令的不算
      const 有任務 = 摘要.開始時間 !== null || 摘要.結束時間 !== null
      if (有任務 && (最近活動 === null || 最後活動 > 最近活動)) 最近活動 = 最後活動
      // 30 分鐘沒有新紀錄就不算工作中，避免 Codex 異常中斷、沒寫結束標記時一直顯示工作中
      const 太久沒動靜 = 現在 - 最後活動 > 30 * 60 * 1000

      // 有開始、沒有更晚的結束 → 還在工作（長時間思考時紀錄可能好幾分鐘不動）；只開著 Codex 還沒下指令時沒有開始標記，不算工作
      const 進行中 =
        摘要.開始時間 !== null && (摘要.結束時間 === null || 摘要.開始時間 > 摘要.結束時間)

      // 側邊面板的近期任務：下過指令的最新 3 個，交辦內容每個檔案只讀一次檔頭
      // shortcut: 一個紀錄檔算一筆、用時從建檔算到最後一次結束，互動式多輪對話的用時會包含中間閒置
      if (有任務 && 近期任務.length < 3) {
        let 交辦內容 = 交辦內容快取.get(檔.路徑)
        if (交辦內容 === undefined) {
          交辦內容 = 找出交辦內容(await $.fs.read(檔.路徑, { offset: 0, length: 393216 }))
          // 剛開始的前幾秒交辦內容還沒寫進檔案：工作中又沒找到就先不記，下次檢查再讀
          if (交辦內容 || !進行中) 交辦內容快取.set(檔.路徑, 交辦內容)
        }
        const 建檔時間 = 檔名時間(檔.路徑) ?? 檔.修改時間
        let 任務狀態: RecentTask['status'] = 'stopped'
        if (進行中 && !太久沒動靜) 任務狀態 = 'working'
        else if (!進行中 && 摘要.結束時間 !== null) 任務狀態 = 'done'
        近期任務.push({
          id: 檔.路徑,
          title: 交辦內容,
          startedAt: 建檔時間,
          durationMs: 任務狀態 === 'done' && 摘要.結束時間 !== null ? Math.max(0, 摘要.結束時間 - 建檔時間) : null,
          status: 任務狀態,
        })
      }

      if (太久沒動靜) continue
      if (進行中) {
        工作中 = true
        if (摘要.開始時間 !== null && (開始時間 === null || 摘要.開始時間 > 開始時間)) {
          開始時間 = 摘要.開始時間
          最新說明 = 摘要.最新說明 ?? ''
        }
      }
    }

    // 紀錄說還在工作，但系統裡已經沒有 Codex 主程式：任務被中途停止、來不及寫結束標記，直接算已停止，不用等 30 分鐘
    // shortcut: 只支援 Windows（靠 tasklist），要支援 macOS／Linux 時改用 ps
    if (工作中) {
      if (行程檢查 === null || 現在 - 行程檢查.時間 >= 5000) {
        // 查不到行程清單就當成還在，維持原本只看紀錄檔的判斷
        let 還在 = true
        try {
          const 結果 = await $.process.run(['tasklist', '/FO', 'CSV', '/NH'], { timeoutMs: 10000 })
          if (結果.exitCode === 0 && 結果.stdout.trim()) 還在 = 有Codex行程(結果.stdout)
        } catch {
          // tasklist 跑不起來，下次再問
        }
        行程檢查 = { 時間: 現在, 還在 }
      }
      if (!行程檢查.還在) {
        工作中 = false
        開始時間 = null
        最新說明 = ''
        for (const 任務 of 近期任務) {
          if (任務.status === 'working') 任務.status = 'stopped'
        }
      }
    }

    // 快取只留這次看得到的檔案，舊檔案的結果丟掉，避免越積越多
    for (const 路徑 of 紀錄快取.keys()) {
      if (!這次看的檔案.some(檔 => 檔.路徑 === 路徑)) 紀錄快取.delete(路徑)
    }
    for (const 路徑 of 交辦內容快取.keys()) {
      if (!近期任務.some(任務 => 任務.id === 路徑)) 交辦內容快取.delete(路徑)
    }

    // 額度：直接向官方查（約 2 秒）；查不到就沿用上次的，跳提示但不影響其他狀態
    let 查到額度: QuotaWindow[] | null = null
    // 有沒有登入：查到額度就是有，官方回要登入就是沒有；其他錯誤（逾時、斷網）不知道，沿用上次
    let 未登入: boolean | null = null
    if (查額度) {
      try {
        const 結果 = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', '-'], {
          stdin: Codex額度查詢腳本,
          timeoutMs: 20000,
        })
        查到額度 = 解析Codex額度回應(結果.stdout)
        未登入 = false
      } catch (錯誤) {
        const 訊息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
        // 沒登入時卡片與狀態列會標示，不另外跳提示
        if (是Codex未登入(訊息)) 未登入 = true
        else await $.ui.toast(`${中英('Codex 額度沒有更新：', 'Codex usage was not updated: ')}${訊息}`)
      }
    }

    // npm 上的最新版本：和額度一起查（打開狀態列、按重新整理、任務結束時）；查不到沿用上次的，不提示
    let 最新版本: string | null = null
    if (查額度) {
      try {
        const 回應 = await $.http.fetch('https://registry.npmjs.org/@openai/codex/latest', { timeoutMs: 10000 })
        const 版本 = 回應.ok ? JSON.parse(回應.text).version : null
        if (typeof 版本 === 'string') 最新版本 = 版本
      } catch {
        // 斷網或 npm 沒回應，下次再查
      }
    }

    // 先算出新狀態，和目前的比對，內容變了才寫入
    const 舊 = await read($, 快照)
    // 沒向官方查時，紀錄裡比畫面上更新的額度就拿來用（工作中每輪更新）；比較舊的不蓋掉官方查到的數字
    let 新額度 = 查到額度
    let 額度時間 = 查到額度 ? 現在 : 舊.quotaUpdatedAt
    if (!查到額度 && 紀錄額度 && 紀錄額度.更新於 > (舊.quotaUpdatedAt ?? 0)) {
      新額度 = 紀錄額度.視窗
      額度時間 = 紀錄額度.更新於
    }
    const 新: CodexSnapshot = {
      isInstalled: true,
      isWorking: 工作中,
      startedAt: 工作中 ? 開始時間 : null,
      // 只取到分鐘，工作中紀錄一直寫入時才不會每秒變
      lastWorkAt: 最近活動 !== null ? Math.floor(最近活動 / 60000) * 60000 : 舊.lastWorkAt,
      quotas: 套用重置(新額度 ?? 舊.quotas, 現在, 視窗 => ({ ...視窗, usedPercent: 0, resetsAt: null })),
      quotaUpdatedAt: 額度時間,
      model: 設定 ? 設定.模型 : 舊.model,
      effort: 設定 ? 設定.推理深度 : 舊.effort,
      isFast: 設定 ? 設定.快速模式 : 舊.isFast,
      models: 模型清單 ?? 舊.models,
      recentTasks: 近期任務,
      version: 安裝版本 ?? 舊.version,
      latestVersion: 最新版本 ?? 舊.latestVersion,
      signedOut: 未登入 ?? 舊.signedOut,
      // 錯誤只在完整重讀時更新；平常只看紀錄檔的檢查不清掉它，訊息才看得到
      error: 完整 ? 讀取錯誤 : 舊.error,
    }
    if (JSON.stringify(新) !== JSON.stringify(舊)) await update($, 快照, () => 新)
    if ((await read($, 實況)).codexMessage !== 最新說明) await update($, 實況, 舊實況 => ({ ...舊實況, codexMessage: 最新說明 }))
    // 任務剛結束：重讀一次，額度才是這次任務用完後的數字
    if (舊.isWorking && !工作中) void 輪詢($, true)
  } catch (錯誤) {
    // 平常只看紀錄檔的檢查讀不到就下次再試（和 agy 相同），完整重讀才顯示錯誤
    if (!完整) return
    const 訊息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
    if ((await read($, 快照)).error !== 訊息) await update($, 快照, 舊 => ({ ...舊, error: 訊息 }))
  }
}

// ===== 按鈕寫回 config.toml =====

async function 寫入設定($: EngineInterface, 變更: { 鍵: string; 值: string | null }[]): Promise<void> {
  try {
    const 資料夾 = await 取得Codex資料夾($)
    const 設定路徑 = `${資料夾}/config.toml`
    let 設定文字 = ''
    let version: number | undefined

    // 檔案存在時，每次修改前都把目前內容備份成上一版（覆蓋舊備份），改壞了可以退回一步
    // 讀取時記下版本，寫入時若檔案已被別人改過就放棄，避免覆蓋 Codex 自己的寫入
    if (await $.fs.exists(設定路徑)) {
      await $.fs.copy(設定路徑, `${設定路徑}.bak-cli-panel`)
      version = (await $.fs.stat(設定路徑)).version
      設定文字 = await $.fs.read(設定路徑)
    }
    for (const 項 of 變更) 設定文字 = 改寫頂層設定(設定文字, 項.鍵, 項.值)
    if (version === undefined) await $.fs.write(設定路徑, 設定文字)
    else await $.fs.write(設定路徑, 設定文字, { ifVersion: version })

    await $.ui.toast(中英('Codex 設定已更新，新對話開始套用', 'Codex settings updated; they apply from the next conversation'))
  } catch (錯誤) {
    const 訊息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
    await $.ui.toast(`${中英('Codex 設定沒有寫入：', 'Codex settings were not saved: ')}${訊息}`)
  }
  // 重讀設定檔，狀態列與選單才會換成新值；不查額度
  await 輪詢($, true, false)
}

// ===== Codex 版本與更新（npm 全域安裝的 @openai/codex）=====

// 讀 %APPDATA%\npm\node_modules\@openai\codex\package.json 的版本；讀不到（不是用 npm 裝的）回傳空字串
async function 讀取Codex版本($: EngineInterface): Promise<string> {
  try {
    const 漫遊資料夾 = await $.env.get('APPDATA')
    if (!漫遊資料夾) return ''
    const 路徑 = `${漫遊資料夾.replace(/\\/g, '/')}/npm/node_modules/@openai/codex/package.json`
    if (!(await $.fs.exists(路徑))) return ''
    const 版本 = JSON.parse(await $.fs.read(路徑)).version
    return typeof 版本 === 'string' ? 版本 : ''
  } catch {
    return ''
  }
}

// 比對「主.次.修」三段數字，最新版比較大才算有新版；任一邊讀不到或看不懂就當作沒有
export function 有新版(目前: string, 最新: string): boolean {
  if (!目前 || !最新) return false
  const 目前各段 = (目前.split('-')[0] ?? '').split('.')
  const 最新各段 = (最新.split('-')[0] ?? '').split('.')
  for (let i = 0; i < 3; i++) {
    const 舊數字 = Number(目前各段[i] ?? 0)
    const 新數字 = Number(最新各段[i] ?? 0)
    if (Number.isNaN(舊數字) || Number.isNaN(新數字)) return false
    if (新數字 > 舊數字) return true
    if (新數字 < 舊數字) return false
  }
  return false
}

// 桌面版的 PATH 可能是舊的，先重新載入再跑 npm；最後把 npm 的結束代碼傳回來
// 明確呼叫 npm.cmd：寫 npm 會找到 npm.ps1，Windows 預設的執行原則會擋下 .ps1，npm 根本沒跑
// npm 沒跑起來時 $LASTEXITCODE 是空的，exit 空值會變成 0，所以空值一律當失敗
// shortcut: 只支援 Windows（靠 powershell.exe），和額度查詢相同
const Codex更新腳本 = [
  "$env:Path = [Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')",
  'npm.cmd install -g @openai/codex@latest',
  'if ($null -eq $LASTEXITCODE) { exit 1 }',
  'exit $LASTEXITCODE',
  '',
].join('\r\n')

// 面板的「更新」按鈕：Codex 工作中不更新（Windows 上檔案被占用會更新失敗，也會打斷任務）
async function 更新Codex($: EngineInterface): Promise<void> {
  if (await read($, 更新Codex中)) return
  if ((await read($, 快照)).isWorking) {
    await $.ui.toast(中英('Codex 正在工作，等任務結束再更新', 'Codex is working; update after the task ends'))
    return
  }
  await update($, 更新Codex中, () => true)
  try {
    const 結果 = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', '-'], {
      stdin: Codex更新腳本,
      timeoutMs: 300000,
    })
    if (結果.exitCode !== 0) {
      // npm 的錯誤訊息很長，只留最後幾行
      const 訊息 = (結果.stderr.trim() || 結果.stdout.trim()).split(/\r?\n/).slice(-3).join(' ')
      await $.ui.toast(`${中英('Codex 沒有更新成功：', 'Codex update failed: ')}${訊息 || `${中英('npm 結束代碼', 'npm exit code')} ${結果.exitCode}`}`)
    } else {
      // 重讀版本與設定；不查額度
      await 輪詢($, true, false)
      await $.ui.toast(`${中英('Codex 已更新到', 'Codex updated to')} ${(await read($, 快照)).version}`)
    }
  } catch (錯誤) {
    await $.ui.toast(`${中英('Codex 沒有更新成功：', 'Codex update failed: ')}${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}`)
  } finally {
    await update($, 更新Codex中, () => false)
  }
}

// ===== cli-panel 自己的版本與更新（GitHub duke7788/cli-panel）=====

// 讀本機 plugin.json 的版本、資料夾是不是 git，並向 GitHub 查最新版本；查不到沿用上次的，不提示
async function 讀取面板版本($: EngineInterface): Promise<void> {
  let 本機版本 = ''
  let 是git = false
  try {
    本機版本 = JSON.parse(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)).version ?? ''
    是git = await $.fs.exists(`${$.plugin.root}/.git`)
  } catch {
    // 讀不到就不顯示版本
  }

  let 最新版本: string | null = null
  try {
    const 回應 = await $.http.fetch('https://raw.githubusercontent.com/duke7788/cli-panel/main/.claude-plugin/plugin.json', { timeoutMs: 10000 })
    const 版本 = 回應.ok ? JSON.parse(回應.text).version : null
    if (typeof 版本 === 'string') 最新版本 = 版本
  } catch {
    // 斷網或 GitHub 沒回應，下次再查
  }

  await update($, 面板版本, 舊 => ({ ...舊, version: 本機版本, isGit: 是git, latestVersion: 最新版本 ?? 舊.latestVersion }))
}

// 用目前這個 Claude 程式更新外掛；GitHub 的 marketplace.json 也叫 local-mods，從 GitHub 安裝或本機資料夾安裝都是 cli-panel@local-mods
// 程式位置由 CLAUDE_PID 找（桌面版內附、原生安裝都是 claude.exe）；用 npm 裝的 Claude 會找到 node.exe，改找 PATH 上的 claude.exe 或 claude.cmd
// 不呼叫任何 .ps1，Windows 10／11 預設的執行原則不會擋；結束代碼是空的一律當失敗
// 腳本經標準輸入送給 PowerShell，中文系統可能用 Big5 讀而變亂碼，所以腳本裡不放中文：找不到程式時回傳 找不到Claude代碼，由面板顯示中文
// shortcut: 只支援 Windows（靠 powershell.exe），和額度查詢相同
const 找不到Claude代碼 = 9
const 面板更新腳本 = [
  "$env:Path = [Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')",
  '$claude = (Get-Process -Id $env:CLAUDE_PID -ErrorAction SilentlyContinue).Path',
  "if (-not $claude -or [IO.Path]::GetFileName($claude) -ne 'claude.exe') { $claude = (Get-Command claude.exe, claude.cmd -ErrorAction SilentlyContinue | Select-Object -First 1).Source }",
  `if (-not $claude) { exit ${找不到Claude代碼} }`,
  '& $claude plugin marketplace update local-mods',
  'if ($LASTEXITCODE -ne 0) { exit 1 }',
  '& $claude plugin update cli-panel@local-mods',
  'if ($null -eq $LASTEXITCODE) { exit 1 }',
  'exit $LASTEXITCODE',
  '',
].join('\r\n')

// 面板的「更新」按鈕：本機 git 資料夾先 git pull，再用 claude plugin update 更新（從 GitHub 安裝的只有這一步）
// mod 不能自己重新載入，更新完請使用者執行 /reload-plugins
async function 更新面板($: EngineInterface): Promise<void> {
  if ((await read($, 面板版本)).isUpdating) return
  await update($, 面板版本, 舊 => ({ ...舊, isUpdating: true }))
  try {
    // 指令的錯誤訊息很長，只留最後幾行
    const 錯誤摘要 = (結果: { exitCode: number; stdout: string; stderr: string }, 名稱: string) =>
      (結果.stderr.trim() || 結果.stdout.trim()).split(/\r?\n/).slice(-3).join(' ') || `${名稱} ${中英('結束代碼', 'exit code')} ${結果.exitCode}`
    const 更新失敗 = 中英('cli-panel 沒有更新成功：', 'cli-panel update failed: ')

    if ((await read($, 面板版本)).isGit) {
      const 拉取 = await $.process.run(['git', '-C', $.plugin.root, 'pull', '--ff-only'], { timeoutMs: 120000 })
      if (拉取.exitCode !== 0) {
        await $.ui.toast(`${更新失敗}${錯誤摘要(拉取, 'git')}`)
        return
      }
    }

    // CLAUDE_PID 等變數 $.process.run 不會自動帶，要從 hookEnv 拿
    const 結果 = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', '-'], {
      stdin: 面板更新腳本,
      env: await $.process.hookEnv(),
      timeoutMs: 300000,
    })
    if (結果.exitCode === 找不到Claude代碼) {
      await $.ui.toast(
        更新失敗 +
          中英('找不到 claude 程式，請在終端機執行 claude plugin update cli-panel@local-mods', 'cannot find the claude program; run claude plugin update cli-panel@local-mods in a terminal'),
      )
      return
    }
    if (結果.exitCode !== 0) {
      await $.ui.toast(`${更新失敗}${錯誤摘要(結果, 'claude plugin update')}`)
      return
    }

    // 從 GitHub 安裝的，新版放在另一個資料夾，重新載入前讀不到新的 plugin.json，直接顯示成 GitHub 上的版本
    await update($, 面板版本, 舊 => ({ ...舊, version: 舊.latestVersion || 舊.version }))
    const 新版本 = (await read($, 面板版本)).version
    await $.ui.toast(中英(`cli-panel 已更新到 ${新版本}，執行 /reload-plugins 或開新對話後套用`, `cli-panel updated to ${新版本}; run /reload-plugins or start a new conversation to apply it`))
  } catch (錯誤) {
    await $.ui.toast(`${中英('cli-panel 沒有更新成功：', 'cli-panel update failed: ')}${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}`)
  } finally {
    await update($, 面板版本, 舊 => ({ ...舊, isUpdating: false }))
  }
}

// ===== agy（Antigravity CLI）=====

// agy usage 每列以 Tab 分隔：模型群組、額度種類、剩餘百分比、重置時間
// 例：Gemini Models	Weekly Limit Remaining	100%	2026-12-15T01:32:26Z
export function 解析agy額度(輸出: string): AgyQuota[] {
  const 結果: AgyQuota[] = []
  for (const 行 of 輸出.split(/\r?\n/)) {
    const 欄位 = 行.split('\t')
    if (欄位.length < 4) continue
    const 剩餘 = Number.parseInt(欄位[2] ?? '', 10)
    if (Number.isNaN(剩餘)) continue

    const 群組 = (欄位[0] ?? '').replace(/\s*models$/i, '').replace(/^Claude and GPT$/i, 'Claude／GPT')
    let 週期 = 欄位[1] ?? ''
    if (/weekly/i.test(週期)) 週期 = '每週'
    else if (/five hour/i.test(週期)) 週期 = '5 小時'

    // 從沒用過的額度，重置時間是 1970-01-01
    const 重置 = Date.parse(欄位[3] ?? '')
    結果.push({ label: `${群組} ${週期}`, remainingPercent: 剩餘, resetsAt: 重置 > 0 ? 重置 : null })
  }
  return 結果
}

// 桌面版可能在安裝 agy 之前就已啟動，PATH 還沒有它，所以直接指定安裝位置
async function 取得agy執行檔($: EngineInterface): Promise<string> {
  const 本機資料 = await $.env.get('LOCALAPPDATA')
  return 本機資料 ? `${本機資料}\\agy\\bin\\agy.exe` : 'agy'
}

// agy 的預設模型存在 settings.json 的 model 鍵，值要寫 agy models 第二欄的標籤；寫代號 agy 不認
async function 取得agy設定路徑($: EngineInterface): Promise<string> {
  const 家目錄 = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''
  return `${家目錄.replace(/\\/g, '/')}/.gemini/antigravity-cli/settings.json`
}

// 設定檔裡的值不是字串時當成沒設定
function 文字值(值: unknown): string {
  return typeof 值 === 'string' ? 值 : ''
}

// 這次載入 mod 後有沒有問過 agy 的預設模型
let 問過預設模型 = false

// 讀目前的模型設定（settings.json）與額度（agy usage）
async function 讀取agy狀態($: EngineInterface): Promise<void> {
  // 側邊面板關掉 Agy 時不啟動 agy
  if (!(await read($, 啟用)).agy) return
  try {
    // 官方安裝位置沒有 agy.exe 就當成沒裝 agy，面板與 HUD 都不顯示
    const 執行檔 = await 取得agy執行檔($)
    if (!(await $.fs.exists(執行檔))) {
      await update($, agy快照, 舊 => (舊.isInstalled ? { ...舊, isInstalled: false } : 舊))
      return
    }
    // 先標成有裝，後面讀取失敗時卡片仍會出現並顯示錯誤
    await update($, agy快照, 舊 => (舊.isInstalled ? 舊 : { ...舊, isInstalled: true }))

    // 先讀本機的模型設定並寫入狀態，再查額度：額度查不到（例如斷網）時模型照樣顯示
    // 模型存在 model 鍵；Orchestrator 的決策、執行模型存在 orchestrator.planner／executor，跟預設相同時 agy 不會寫入
    const 設定路徑 = await 取得agy設定路徑($)
    let 設定: Record<string, unknown> = {}
    if (await $.fs.exists(設定路徑)) 設定 = JSON.parse(await $.fs.read(設定路徑))
    const 協調 = (設定.orchestrator ?? {}) as Record<string, unknown>
    const 模型 = 文字值(設定.model)
    const 決策 = 文字值(協調.planner)
    const 執行 = 文字值(協調.executor)
    await update($, agy快照, 舊 =>
      舊.model === 模型 && 舊.planner === 決策 && 舊.executor === 執行 ? 舊 : { ...舊, model: 模型, planner: 決策, executor: 執行 },
    )

    const 結果 = await $.process.run([執行檔, 'usage'], { timeoutMs: 30000 })
    const 額度 = 結果.exitCode === 0 ? 解析agy額度(結果.stdout) : []
    if (!額度.length) {
      // 查不到額度時問 agy 有沒有登入：agy login --status 已登入回 0、沒登入回 1（約 0.4 秒）
      // agy -p 紀錄開頭的「not authenticated, trying silent auth」每次都有、接著就登入成功，不能拿來判斷
      const 登入 = await $.process.run([執行檔, 'login', '--status'], { timeoutMs: 30000 })
      if (登入.exitCode === 1) {
        await update($, agy快照, 舊 => (舊.signedOut && 舊.error === null ? 舊 : { ...舊, signedOut: true, error: null }))
        return
      }
      if (結果.exitCode !== 0) throw new Error(結果.stderr.trim() || `agy usage ${中英('結束代碼', 'exit code')} ${結果.exitCode}`)
      throw new Error(中英('看不懂 agy usage 的輸出', 'Cannot parse the output of agy usage'))
    }

    // 沒設定模型時問 agy 實際用哪個，推理深度選單才知道要列什麼；結果不影響額度顯示
    // 每次載入 mod 只問一次、不永久沿用：agy 更新後預設模型可能換了
    let 預設模型 = (await read($, agy快照)).defaultModel
    if (!模型 && !問過預設模型) {
      const 回報 = await $.process.run([執行檔, '-p', '/model'], { timeoutMs: 30000 })
      if (回報.exitCode === 0) {
        預設模型 = (回報.stdout.split(/\r?\n/)[0]?.split('\t')[1] ?? '').trim()
        問過預設模型 = true
      }
    }

    const 現在 = await $.clock.now()
    await update($, agy快照, 舊 => ({
      ...舊,
      isInstalled: true,
      quotas: 額度,
      quotaUpdatedAt: 現在,
      defaultModel: 預設模型,
      signedOut: false,
      error: null,
    }))
  } catch (錯誤) {
    const 訊息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
    await update($, agy快照, 舊 => (舊.error === 訊息 ? 舊 : { ...舊, error: 訊息 }))
  }
}

// agy models 每列是「代號 Tab 標籤」，只留標籤
async function 讀取agy模型清單($: EngineInterface): Promise<void> {
  if (!(await read($, 啟用)).agy) return
  try {
    const 執行檔 = await 取得agy執行檔($)
    if (!(await $.fs.exists(執行檔))) return
    const 結果 = await $.process.run([執行檔, 'models'], { timeoutMs: 30000 })
    if (結果.exitCode !== 0) throw new Error(結果.stderr.trim() || `agy models ${中英('結束代碼', 'exit code')} ${結果.exitCode}`)
    const 清單: string[] = []
    for (const 行 of 結果.stdout.split(/\r?\n/)) {
      const 標籤 = (行.split('\t')[1] ?? '').trim()
      if (標籤) 清單.push(標籤)
    }
    if (!清單.length) throw new Error(中英('看不懂 agy models 的輸出', 'Cannot parse the output of agy models'))
    await update($, agy快照, 舊 => (JSON.stringify(舊.models) === JSON.stringify(清單) ? 舊 : { ...舊, models: 清單 }))

    // 版本：agy --version 只印一行版本號（約 0.3 秒）；agy 會自己在背景更新，這裡只顯示
    const 版本結果 = await $.process.run([執行檔, '--version'], { timeoutMs: 30000 })
    const 版本 = 版本結果.exitCode === 0 ? (版本結果.stdout.trim().split(/\r?\n/)[0] ?? '').trim() : ''
    if (/^\d+(\.\d+)+/.test(版本)) await update($, agy快照, 舊 => (舊.version === 版本 ? 舊 : { ...舊, version: 版本 }))

    // Orchestrator 的決策、執行可選模型：agy 沒有提供（agy models、agy acp 都沒有），只有官方模型說明頁的表格寫明
    // 斷網時沿用上次的清單；頁面讀到了卻看不懂時，面板另外提示
    try {
      const 回應 = await $.http.fetch('https://antigravity.google/docs/models/', { timeoutMs: 10000 })
      if (回應.ok) {
        const 協調 = 解析協調模型(回應.text)
        const 看不懂 = 協調 === null
        await update($, agy快照, 舊 => {
          const 清單 = 協調 ?? 舊.orchestratorModels
          if (舊.orchestratorPageUnreadable === 看不懂 && JSON.stringify(舊.orchestratorModels) === JSON.stringify(清單)) return 舊
          return { ...舊, orchestratorModels: 清單, orchestratorPageUnreadable: 看不懂 }
        })
        if (協調) await $.store.set(協調清單存放鍵, 協調)
      }
    } catch {
      // 斷網、官方沒回應或存不下來，下次重新整理再查
    }
  } catch (錯誤) {
    const 訊息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
    await update($, agy快照, 舊 => (舊.error === 訊息 ? 舊 : { ...舊, error: 訊息 }))
  }
}

// 推理深度由淺到深；agy 把它寫在標籤的括號裡
const agy推理深度 = ['Low', 'Medium', 'High', 'XHigh', 'Max']

// 「Gemini 4 Neon (High)」拆成模型與推理深度；括號裡不是推理深度的（Orchestrator (Neon)）整個當模型名稱
export function 拆解agy模型(標籤: string): { 模型: string; 深度: string } {
  const 結果 = 標籤.match(/^(.*) \(([^)]+)\)$/)
  if (結果 && agy推理深度.includes(結果[2] ?? '')) return { 模型: 結果[1] ?? 標籤, 深度: 結果[2] ?? '' }
  return { 模型: 標籤, 深度: '' }
}

// 換模型時保留目前推理深度；新模型沒有這個深度就用 High（agy 預設），再沒有就用清單第一個
export function 挑選agy標籤(清單: string[], 模型: string, 想要深度: string): string {
  const 候選 = 清單.filter(標籤 => 拆解agy模型(標籤).模型 === 模型)
  return 候選.find(標籤 => 拆解agy模型(標籤).深度 === 想要深度) ?? 候選.find(標籤 => 拆解agy模型(標籤).深度 === 'High') ?? 候選[0] ?? ''
}

// Orchestrator 的決策、執行兩個角色；可選模型從官方模型說明頁抓（解析協調模型）
const 協調角色 = {
  planner: { 名稱: () => 中英('決策', 'Planner') },
  executor: { 名稱: () => 中英('執行', 'Executor') },
} as const

// 官方模型說明頁（antigravity.google/docs/models/）的 Orchestrator 表格：
// 「Orchestrator Model」「Executor Model」兩列的 Supported models 欄，模型名稱包在 <strong> 裡，預設的後面寫 (default)
// 預設的排第一；任一列讀不到就回 null
export function 解析協調模型(網頁: string): { planner: string[]; executor: string[] } | null {
  const 結果 = { planner: [] as string[], executor: [] as string[] }
  for (const 片段 of 網頁.split('<tr')) {
    // 只看這一列：表格後面的說明文字也會提到 Orchestrator Model
    const 列 = 片段.split('</tr>')[0] ?? ''
    let 角色: 'planner' | 'executor' | null = null
    if (列.includes('<strong>Orchestrator Model</strong>')) 角色 = 'planner'
    else if (列.includes('<strong>Executor Model</strong>')) 角色 = 'executor'
    if (!角色) continue

    const 欄 = 列.split('data-label="Supported models"')[1] ?? ''
    for (const 符合 of 欄.matchAll(/<strong>([^<]+)<\/strong>(?:<\/a>)?(\s*\(default\))?/g)) {
      const 名稱 = (符合[1] ?? '').trim()
      if (!名稱 || 結果[角色].includes(名稱)) continue
      if (符合[2]) 結果[角色].unshift(名稱)
      else 結果[角色].push(名稱)
    }
  }
  return 結果.planner.length && 結果.executor.length ? 結果 : null
}

// 寫回 settings.json，其他設定原樣保留；空字串代表改回 agy 預設（刪掉那個鍵）
// model 寫在最外層，planner／executor 寫在 orchestrator 底下
async function 寫入agy設定($: EngineInterface, 鍵: 'model' | 'planner' | 'executor', 標籤: string): Promise<void> {
  try {
    const 設定路徑 = await 取得agy設定路徑($)
    let 設定: Record<string, unknown> = {}
    let 版本: number | undefined

    // 檔案存在時，每次修改前都把目前內容備份成上一版（覆蓋舊備份），並記下版本，寫入時若被 agy 改過就放棄
    if (await $.fs.exists(設定路徑)) {
      await $.fs.copy(設定路徑, `${設定路徑}.bak-cli-panel`)
      版本 = (await $.fs.stat(設定路徑)).version
      設定 = JSON.parse(await $.fs.read(設定路徑))
    }

    if (鍵 === 'model') {
      if (標籤) 設定.model = 標籤
      else delete 設定.model
    } else {
      const 原本 = 設定.orchestrator
      const 協調 = 原本 && typeof 原本 === 'object' ? (原本 as Record<string, unknown>) : {}
      if (標籤) 協調[鍵] = 標籤
      else delete 協調[鍵]
      // 決策、執行都改回預設時，整個 orchestrator 拿掉
      if (Object.keys(協調).length) 設定.orchestrator = 協調
      else delete 設定.orchestrator
    }
    const 文字 = JSON.stringify(設定, null, 2) + '\n'
    if (版本 === undefined) await $.fs.write(設定路徑, 文字)
    else await $.fs.write(設定路徑, 文字, { ifVersion: 版本 })

    await update($, agy快照, 舊 => ({ ...舊, [鍵]: 標籤 }))
    const 項目 = 鍵 === 'model' ? 中英('預設模型', 'default model') : 中英(`${協調角色[鍵].名稱()}模型`, `${協調角色[鍵].名稱().toLowerCase()} model`)
    await $.ui.toast(中英(`Antigravity ${項目}已更新，下次執行就會套用`, `Antigravity ${項目} updated; it applies on the next run`))
  } catch (錯誤) {
    const 訊息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
    await $.ui.toast(`${中英('Antigravity 設定沒有寫入：', 'Antigravity settings were not saved: ')}${訊息}`)
  }
}

// ===== agy 工作狀態：讀 agy 每次執行留下的紀錄檔 =====
// 每次執行 agy 都會在 log 資料夾留一個 cli-日期_時間.log：有「Print mode: starting」而且送出訊息（sending message）才是 agy -p 任務
// （agy usage 沒有 Print mode；agy -p "/model" 這類斜線指令不送出訊息，都不算），
// 結束時會寫「Language server shutting down」。背景執行、終端機或其他對話裡跑的 agy -p 都看得到

// 對話編號：「Print mode: conversation=<編號>, sending message」那一行的編號，用來對 agy conversations list 的標題
// 回應次數：送出訊息後呼叫模型（generateContent）的次數，工作中顯示「已回應 N 次」當作大概進度
// 登入失敗：agy -p 沒登入、又沒有終端機可以互動登入（Claude 交辦時就是這樣），或登入出錯、逾時、被中斷，沒送出訊息就結束
// 字串取自 agy.exe 1.6.0 內的訊息，沒有實際登出測過
export type agy紀錄摘要 = { 是任務: boolean; 已結束: boolean; 經過毫秒: number; 對話編號: string; 回應次數: number; 登入失敗: boolean }

// 每行開頭是「I1208 11:13:05.155758」這種本機時間；只用時分秒與毫秒算任務已跑多久，不受時區影響
function 行內時刻(行: string): number | null {
  const 符合 = 行.match(/^[IWEF]\d{4} (\d\d):(\d\d):(\d\d)(?:\.(\d{1,3}))?/)
  if (!符合) return null
  const 毫秒 = Number((符合[4] ?? '0').padEnd(3, '0'))
  return ((Number(符合[1]) * 60 + Number(符合[2])) * 60 + Number(符合[3])) * 1000 + 毫秒
}

export function 解析agy紀錄(內容: string): agy紀錄摘要 {
  let 是任務 = false
  let 開始時刻: number | null = null
  let 最後時刻: number | null = null
  let 已結束 = false
  let 對話編號 = ''
  let 回應次數 = 0
  let 登入失敗 = false
  for (const 行 of 內容.split('\n')) {
    if (/Print mode: (not logged in and no controlling terminal|auth error|auth timed out|auth cancelled)/.test(行)) 登入失敗 = true
    if (是任務 && (行.includes('v1internal:streamGenerateContent') || 行.includes('v1internal:generateContent'))) 回應次數++
    const 時刻 = 行內時刻(行)
    if (時刻 !== null) 最後時刻 = 時刻
    // 多執行緒同時寫入時行可能黏在一起，取不到時刻就用前一行的
    if (開始時刻 === null && 行.includes('Print mode: starting')) 開始時刻 = 時刻 ?? 最後時刻
    if (開始時刻 !== null && 行.includes('sending message')) {
      是任務 = true
      對話編號 = 行.match(/Print mode: conversation=([0-9a-f-]+)/)?.[1] ?? 對話編號
    }
    // 實測偶爾在送出訊息前就有一行 shutting down（原因不明），送出訊息後的才算結束
    if (是任務 && 行.includes('Language server shutting down')) 已結束 = true
  }

  let 經過毫秒 = 開始時刻 !== null && 最後時刻 !== null ? 最後時刻 - 開始時刻 : 0
  // 跨過午夜
  if (經過毫秒 < 0) 經過毫秒 += 24 * 60 * 60 * 1000
  return { 是任務, 已結束, 經過毫秒, 對話編號, 回應次數, 登入失敗 }
}

// agy conversations list 每列：編號、大小、修改時間、狀態、標題；沒有標題的寫 (untitled)
// 例：11111111-2222-4333-8444-555555555555  2.8 MB    2026-12-08 16:45  idle    請整理這個資料夾的報表…
// 標題太長時 agy 會依位元組截斷，可能留下半個中文字，去掉後補「…」
export function 解析agy對話標題(輸出: string): Map<string, string> {
  const 標題們 = new Map<string, string>()
  for (const 行 of 輸出.split(/\r?\n/)) {
    const 符合 = 行.match(/^([0-9a-f-]{36})\s+\S+ \S+\s+\d{4}-\d\d-\d\d \d\d:\d\d\s+\S+\s+(.*)$/)
    if (!符合) continue
    let 標題 = (符合[2] ?? '').trim()
    if (標題 === '(untitled)') 標題 = ''
    if (標題.includes('\uFFFD')) 標題 = 標題.replace(/\uFFFD+$/, '').replace(/\uFFFD/g, '') + '…'
    標題們.set(符合[1] ?? '', 標題)
  }
  return 標題們
}

// agy 對話編號 → 標題；重新載入 mod 時清空，畫面先沿用狀態裡上次的標題
const agy標題 = new Map<string, string>()
// 上次為了補工作中任務的標題去讀清單的時間
let 上次補讀標題 = 0

// 只在打開狀態列、按重新整理與 agy 任務開始或結束時跑（約 0.3 秒）
async function 讀取agy標題($: EngineInterface): Promise<void> {
  if (!(await read($, 啟用)).agy) return
  try {
    const 執行檔 = await 取得agy執行檔($)
    if (!(await $.fs.exists(執行檔))) return
    const 結果 = await $.process.run([執行檔, 'conversations', 'list'], { timeoutMs: 30000 })
    if (結果.exitCode !== 0) return
    for (const [編號, 標題] of 解析agy對話標題(結果.stdout)) agy標題.set(編號, 標題)
    // 用新的標題重算近期任務
    await 檢查agy工作($)
  } catch {
    // 標題拿不到只影響近期任務的說明文字，不提示
  }
}

// 上次查 agy 主程式還在不在的結果：和 Codex 一樣，工作中每秒輪詢時最多 5 秒問一次 tasklist
let agy行程檢查: { 時間: number; 還在: boolean } | null = null

// tasklist /FO CSV /NH 的輸出裡有沒有 agy 主程式 agy.exe
export function 有agy行程(輸出: string): boolean {
  for (const 行 of 輸出.split(/\r?\n/)) {
    if (行.toLowerCase().startsWith('"agy.exe",')) return true
  }
  return false
}

// 紀錄檔名裡的本機時間：cli-20261208_164410.log
function agy檔名時間(檔名: string): number | null {
  const 符合 = 檔名.match(/^cli-(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)/)
  if (!符合) return null
  return new Date(Number(符合[1]), Number(符合[2]) - 1, Number(符合[3]), Number(符合[4]), Number(符合[5]), Number(符合[6])).getTime()
}

// 每個紀錄檔上次讀到的大小、修改時間與解析結果；大小與修改時間都沒變就不重讀
const agy紀錄快取 = new Map<string, { 大小: number; 修改時間: number; 摘要: agy紀錄摘要 }>()
// 已經跳過「沒登入而中止」提示的紀錄檔，每個只提示一次；重新載入 mod 時清空
const agy已提示登入失敗 = new Set<string>()

async function 檢查agy工作($: EngineInterface): Promise<void> {
  // 側邊面板關掉 Agy 時不讀
  if (!(await read($, 啟用)).agy) return
  try {
    const 資料夾 = (await 取得agy設定路徑($)).replace(/settings\.json$/, 'log')
    if (!(await $.fs.exists(資料夾))) return
    const 現在 = await $.clock.now()

    let 工作中 = false
    let 最新開始: number | null = null
    // 和經過時間同一個任務的模型回應次數
    let 回應次數 = 0
    let 最近任務: number | null = null
    const 這次看的檔案: string[] = []
    const 舊 = await read($, agy快照)
    const 近期任務: RecentTask[] = []
    let 往回看了 = 0
    // 最新一次 agy -p 是不是因為沒登入而中止的紀錄檔
    let 登入失敗檔: string | null = null
    let 看過任務 = false

    // 檔名就是時間，由新到舊看
    const 紀錄檔們 = (await $.fs.list(資料夾)).filter(項 => 項.kind === 'file' && 項.name.startsWith('cli-') && 項.name.endsWith('.log'))
    紀錄檔們.sort((a, b) => (a.name < b.name ? 1 : -1))
    for (const 項 of 紀錄檔們) {
      // 30 分鐘沒寫入的不算工作中：已經結束，或 agy 異常中斷沒寫結束訊息
      const 最近寫入 = 現在 - 項.mtimeMs <= 30 * 60 * 1000
      // 較舊的紀錄檔只為了湊近期任務：湊滿 3 筆、或往回看了 50 個就停（agy usage、agy models 也會留紀錄檔）
      if (!最近寫入 && (近期任務.length >= 3 || 往回看了 >= 50)) continue
      if (!最近寫入) 往回看了++

      const 路徑 = `${資料夾}/${項.name}`
      這次看的檔案.push(路徑)
      let 摘要: agy紀錄摘要
      const 上次 = agy紀錄快取.get(路徑)
      if (上次 && 上次.大小 === 項.size && 上次.修改時間 === 項.mtimeMs) {
        摘要 = 上次.摘要
      } else {
        摘要 = 解析agy紀錄(await $.fs.read(路徑))
        agy紀錄快取.set(路徑, { 大小: 項.size, 修改時間: 項.mtimeMs, 摘要 })
      }
      // 因沒登入而中止的 agy -p 沒送出訊息、不算任務；比它新的任務沒有、也比上次查到額度晚，才算現在沒登入
      if (摘要.登入失敗 && 最近寫入 && !看過任務 && 登入失敗檔 === null && 項.mtimeMs > (舊.quotaUpdatedAt ?? 0)) 登入失敗檔 = 路徑
      if (!摘要.是任務) continue
      看過任務 = true

      // 側邊面板的近期任務：開始時間用檔名的時間，不用修改時間往回推，工作中狀態才不會每秒變
      if (近期任務.length < 3) {
        const 編號 = 摘要.對話編號 || 路徑
        let 任務狀態: RecentTask['status'] = 'stopped'
        if (摘要.已結束) 任務狀態 = 'done'
        else if (最近寫入) 任務狀態 = 'working'
        近期任務.push({
          id: 編號,
          title: agy標題.get(編號) ?? 舊.recentTasks.find(任務 => 任務.id === 編號)?.title ?? '',
          startedAt: agy檔名時間(項.name) ?? 項.mtimeMs - 摘要.經過毫秒,
          durationMs: 摘要.已結束 ? 摘要.經過毫秒 : null,
          status: 任務狀態,
        })
      }
      if (!最近寫入) continue

      if (最近任務 === null || 項.mtimeMs > 最近任務) 最近任務 = 項.mtimeMs
      if (摘要.已結束) continue
      工作中 = true
      // agy 的修改時間會跟著寫入更新，約等於最後一行的時間，往回推就是開始時間
      // 同時有好幾個任務時，顯示最新開始的那個（和 Codex 相同）
      const 開始 = 項.mtimeMs - 摘要.經過毫秒
      if (最新開始 === null || 開始 > 最新開始) {
        最新開始 = 開始
        回應次數 = 摘要.回應次數
      }
    }

    // 紀錄說還在工作，但系統裡已經沒有 agy 主程式：任務被中途停止、來不及寫結束標記，直接算已停止，不用等 30 分鐘（和 Codex 相同）
    // shortcut: 只支援 Windows（靠 tasklist），要支援 macOS／Linux 時改用 ps
    if (工作中) {
      if (agy行程檢查 === null || 現在 - agy行程檢查.時間 >= 5000) {
        // 查不到行程清單就當成還在，維持原本只看紀錄檔的判斷
        let 還在 = true
        try {
          const 結果 = await $.process.run(['tasklist', '/FO', 'CSV', '/NH'], { timeoutMs: 10000 })
          if (結果.exitCode === 0 && 結果.stdout.trim()) 還在 = 有agy行程(結果.stdout)
        } catch {
          // tasklist 跑不起來，下次再問
        }
        agy行程檢查 = { 時間: 現在, 還在 }
      }
      if (!agy行程檢查.還在) {
        工作中 = false
        最新開始 = null
        回應次數 = 0
        for (const 任務 of 近期任務) {
          if (任務.status === 'working') 任務.status = 'stopped'
        }
      }
    }

    // 快取只留這次看得到的檔案
    for (const 路徑 of agy紀錄快取.keys()) {
      if (!這次看的檔案.includes(路徑)) agy紀錄快取.delete(路徑)
    }

    // 先算出新狀態，和目前的比對，內容變了才寫入（工作中每秒都會跑，寫入會讓畫面重畫、按鈕閃動）
    let 開始 = 工作中 ? 最新開始 : null
    // 開始時間是用修改時間往回推的，每次寫入會差幾毫秒；差不到 2 秒就沿用上次的，狀態才不會每秒變
    if (開始 !== null && 舊.startedAt !== null && Math.abs(開始 - 舊.startedAt) < 2000) 開始 = 舊.startedAt
    const 新: AgySnapshot = {
      ...舊,
      isWorking: 工作中,
      startedAt: 開始,
      // 只取到分鐘，任務寫紀錄時才不會一直變
      lastWorkAt: 最近任務 !== null ? Math.floor(最近任務 / 60000) * 60000 : 舊.lastWorkAt,
      quotas: 套用重置(舊.quotas, 現在, 額度 => ({ ...額度, remainingPercent: 100, resetsAt: null })),
      recentTasks: 近期任務,
      // 只在看到登入失敗時標上；清掉要等下次查到額度（讀取agy狀態）
      signedOut: 登入失敗檔 !== null || 舊.signedOut,
    }
    if (JSON.stringify(新) !== JSON.stringify(舊)) await update($, agy快照, () => 新)
    if (登入失敗檔 !== null && !agy已提示登入失敗.has(登入失敗檔)) {
      agy已提示登入失敗.add(登入失敗檔)
      await $.ui.toast(中英('Agy 未登入，剛交辦的任務沒有執行。請在終端機執行 agy login', 'Agy is not signed in, so the task just sent did not run. Run agy login in a terminal'))
    }
    // 任務剛結束：重讀額度；開始或結束時補讀近期任務的標題
    if (舊.isWorking && !工作中) void 讀取agy狀態($)
    if (舊.isWorking !== 工作中) void 讀取agy標題($)
    // 任務剛開始時 agy 還沒建好對話標題：工作中的任務沒有標題就每 10 秒補讀一次
    else if (近期任務.some(任務 => 任務.status === 'working' && !任務.title) && 現在 - 上次補讀標題 > 10000) {
      上次補讀標題 = 現在
      void 讀取agy標題($)
    }
    if ((await read($, 實況)).agyReplies !== 回應次數) await update($, 實況, 舊實況 => ({ ...舊實況, agyReplies: 回應次數 }))
  } catch {
    // 紀錄檔讀不到不影響其他功能，下次再試
  }
}

// Claude 交辦的 codex exec 因沒登入而中止：標成未登入並跳提示
async function 檢查Codex交辦結果($: EngineInterface, 輸出: string): Promise<void> {
  if (!是Codex未登入(輸出)) return
  await update($, 快照, 舊 => (舊.signedOut ? 舊 : { ...舊, signedOut: true }))
  await $.ui.toast(中英('Codex 未登入，剛交辦的任務沒有執行。請在終端機執行 codex login', 'Codex is not signed in, so the task just sent did not run. Run codex login in a terminal'))
}

// ===== 橫列開關與定時檢查 =====

// 只有橫列顯示時才定時檢查；關閉橫列就停止，避免沒人看時一直讀檔、跑指令
let 定時檢查: Timer[] = []

// 這次載入後有沒有讀過 agy 的額度與模型；沒開過狀態列就直接開側邊面板時，由面板補讀一次
let agy已讀取 = false

// 只看官方安裝位置有沒有 agy.exe，不啟動程式
async function 偵測agy安裝($: EngineInterface): Promise<void> {
  if (!(await read($, 啟用)).agy) return
  const 有裝 = await $.fs.exists(await 取得agy執行檔($))
  await update($, agy快照, 舊 => (舊.isInstalled === 有裝 ? 舊 : { ...舊, isInstalled: 有裝 }))
}

// Windows 顯示語言是中文就用中文，其他語言與查不到時都用英文
// shortcut: 只支援 Windows（靠 powershell.exe），和額度查詢相同
async function 偵測語言($: EngineInterface): Promise<UiLanguage> {
  try {
    const 結果 = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', '(Get-UICulture).Name'], { timeoutMs: 10000 })
    if (/^zh(-|$)/i.test(結果.stdout.trim())) return 'zh'
  } catch {
    // 查不到就用英文
  }
  return 'en'
}

// 面板的語言選單：存到 $.store 讓下次對話沿用
async function 設定語言($: EngineInterface, 新語言: UiLanguage): Promise<void> {
  目前語言 = 新語言
  await update($, 語言, () => 目前語言)
  try {
    await $.store.set(語言存放鍵, 目前語言)
  } catch {
    await $.ui.toast(中英('語言已切換，但沒有存下來，下次對話會重新偵測', 'Language switched, but not saved; the next conversation detects it again'))
  }
}

// 側邊面板切換開關：存到 $.store 讓下次對話沿用；重新打開時馬上讀一次，不用等定時檢查
async function 切換使用($: EngineInterface, 哪家: 'codex' | 'agy', 開: boolean): Promise<void> {
  const 新 = { ...(await read($, 啟用)), [哪家]: 開 }
  await update($, 啟用, () => 新)
  try {
    await $.store.set(開關存放鍵, 新)
  } catch {
    await $.ui.toast(中英('開關已套用，但沒有存下來，下次對話會回到預設', 'Applied, but not saved; the next conversation goes back to the default'))
  }
  if (!開) return

  if (哪家 === 'codex') {
    void 輪詢($, true)
  } else {
    await 偵測agy安裝($)
    agy已讀取 = true
    void 檢查agy工作($)
    void 讀取agy狀態($)
    void 讀取agy模型清單($)
    void 讀取agy標題($)
  }
}

async function 切換橫列($: EngineInterface, 顯示: boolean): Promise<void> {
  // 已經顯示、定時檢查也在跑，就不重來
  if (顯示 && 定時檢查.length && (await read($, 顯示橫列))) return
  await update($, 顯示橫列, () => 顯示)
  for (const 計時 of 定時檢查) 計時.cancel()
  定時檢查 = []
  if (!顯示) return

  // 叫出來時先全部重讀一次，畫面才是最新的；放進計時器，不綁在呼叫者（例如 agy -p 的工具呼叫）的流程上拖慢它
  // 之後只看紀錄檔判斷工作狀態：有一家在工作時每秒看一次，都閒置時每 3 秒；額度與模型不定時查，靠重新整理按鈕
  let 秒數 = 0
  定時檢查 = [
    $.clock.after(0, () => void 全部重讀($)),
    $.clock.every(1000, () => {
      秒數++
      void 每秒檢查($, 秒數 % 3 === 0)
    }),
  ]
}

// 上一次檢查還沒跑完就跳過這一次，讀檔慢的時候才不會越疊越多
let 檢查中 = false

// 有一家在工作時每秒讀紀錄檔，都閒置時每 3 秒一次；經過的秒數由 elapsed.tsx 在畫面那端自己跳，這裡不寫狀態
async function 每秒檢查($: EngineInterface, 閒置也檢查: boolean): Promise<void> {
  if (檢查中) return
  檢查中 = true
  try {
    const 有工作 = (await read($, 快照)).isWorking || (await read($, agy快照)).isWorking
    if (!有工作 && !閒置也檢查) return
    await 輪詢($, false)
    await 檢查agy工作($)
  } finally {
    檢查中 = false
  }
}

// 正在全部重讀時再按重新整理不重複執行（每次都要開 PowerShell 查 Codex、跑兩次 agy）
let 重讀中 = false

// 打開狀態列、按重新整理時：Codex 設定、模型清單、額度與 agy 額度、模型清單全部重讀；重讀期間側邊面板顯示「更新中…」
async function 全部重讀($: EngineInterface): Promise<void> {
  if (重讀中) return
  重讀中 = true
  agy已讀取 = true
  await update($, 更新中, () => true)
  try {
    await Promise.all([輪詢($, true), 檢查agy工作($), 讀取agy狀態($), 讀取agy模型清單($), 讀取agy標題($), 讀取面板版本($)])
  } finally {
    重讀中 = false
    await update($, 更新中, () => false)
  }
}

// ===== 任務紀錄面板 =====

// 點近期任務：先開面板顯示基本資料，Codex 再讀整個紀錄檔補上內容；agy 的對話內容格式沒有公開，只顯示基本資料
async function 開啟任務紀錄($: EngineInterface, 哪家: 'codex' | 'agy', 任務: RecentTask): Promise<void> {
  await update($, 任務紀錄, () => ({
    tool: 哪家,
    task: 任務,
    isLoading: 哪家 === 'codex',
    prompt: '',
    messages: [],
    files: [],
    commandCount: 0,
    error: null,
  }))
  await $.ui.open({ id: 紀錄面板, title: `${哪家 === 'codex' ? 'Codex' : 'Antigravity'} ${中英('任務紀錄', 'task log')}`, focus: true })
  if (哪家 !== 'codex') return

  let 結果: Partial<TaskRecord>
  try {
    // 一次最多讀 4 MiB，大檔案分段讀
    // shortcut: 分段處剛好切在中文字中間時那一行會解析失敗而略過，要完整時改成讀位元組再解碼
    const 大小 = (await $.fs.stat(任務.id)).size
    let 全文 = ''
    for (let 起點 = 0; 起點 < 大小; 起點 += 4194304) {
      全文 += await $.fs.read(任務.id, { offset: 起點, length: Math.min(4194304, 大小 - 起點) })
    }
    const 整理 = 解析任務紀錄(全文)
    結果 = { prompt: 整理.交辦內容, messages: 整理.進度, files: 整理.修改檔案, commandCount: 整理.指令數 }
  } catch (錯誤) {
    結果 = { error: `${中英('讀不到紀錄檔：', 'Cannot read the log file: ')}${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}` }
  }
  // 讀檔期間又點了別筆任務，就不蓋掉
  await update($, 任務紀錄, 舊 => (舊 && 舊.task.id === 任務.id ? { ...舊, ...結果, isLoading: false } : 舊))
}

// ===== 時間顯示 =====

function 時分(毫秒: number): string {
  const 時間 = new Date(毫秒)
  const 補零 = (數: number) => String(數).padStart(2, '0')
  return `${補零(時間.getHours())}:${補零(時間.getMinutes())}`
}


function 月日時分(毫秒: number): string {
  const 時間 = new Date(毫秒)
  return `${時間.getMonth() + 1}/${時間.getDate()} ${時分(毫秒)}`
}

// 近期任務的用時：45 秒、8 分 53 秒、1 小時 5 分（英文 45s、8m 53s、1h 5m）
function 用時文字(毫秒: number): string {
  const 秒數 = Math.round(毫秒 / 1000)
  if (秒數 < 60) return 中英(`${秒數} 秒`, `${秒數}s`)
  const 分 = Math.floor(秒數 / 60)
  if (分 < 60) return 中英(`${分} 分 ${秒數 % 60} 秒`, `${分}m ${秒數 % 60}s`)
  return 中英(`${Math.floor(分 / 60)} 小時 ${分 % 60} 分`, `${Math.floor(分 / 60)}h ${分 % 60}m`)
}

// 額度長條的名稱：5 小時、每週
function 週期名稱(分鐘: number | null): string {
  if (分鐘 === null) return 中英('額度', 'Usage')
  if (分鐘 === 10080) return 中英('每週', 'Weekly')
  if (分鐘 % 1440 === 0) return 中英(`${分鐘 / 1440} 天`, `${分鐘 / 1440}d`)
  if (分鐘 % 60 === 0) return 中英(`${分鐘 / 60} 小時`, `${分鐘 / 60}h`)
  return 中英(`${分鐘} 分鐘`, `${分鐘}m`)
}

// agy 額度的名稱是解析時寫進資料的中文（Gemini 5 小時、Claude / GPT 每週），顯示時才換成英文
function agy額度名稱(名稱: string): string {
  return 中英(名稱, 名稱.replace('5 小時', '5h').replace('每週', 'Weekly'))
}

// ===== 註冊 =====

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // 介面語言：存過就沿用；沒存過依 Windows 顯示語言決定並存起來，之後的對話不用再查
    let 存的語言: unknown
    try {
      存的語言 = await $.store.get(語言存放鍵)
    } catch {
      // 存放區無法使用：重新偵測
    }
    if (存的語言 === 'zh' || 存的語言 === 'en') {
      目前語言 = 存的語言
    } else {
      目前語言 = await 偵測語言($)
      try {
        await $.store.set(語言存放鍵, 目前語言)
      } catch {
        // 存不下來就下次再偵測
      }
    }
    await update($, 語言, () => 目前語言)

    await $.command.register({
      name: 'cli-panel',
      description: 中英('顯示 Codex 與 Antigravity 狀態列', 'Show the Codex and Antigravity status bar'),
    })

    // 先讀回上次的使用開關，讀不到（沒存過或存放區無法使用）就兩家都開
    try {
      const 存的 = (await $.store.get(開關存放鍵)) as Partial<EnabledTools> | undefined
      if (存的 && typeof 存的 === 'object') {
        await update($, 啟用, () => ({ codex: 存的.codex !== false, agy: 存的.agy !== false }))
      }
    } catch {
      // 沿用預設：兩家都開
    }

    // 讀回上次從官方說明頁抓到的決策／執行清單；重新載入 mod 時狀態裡已有清單就不蓋掉
    try {
      const 存的 = (await $.store.get(協調清單存放鍵)) as { planner?: unknown; executor?: unknown } | undefined
      const 是字串陣列 = (值: unknown): 值 is string[] => Array.isArray(值) && 值.every(項 => typeof 項 === 'string')
      if (存的 && 是字串陣列(存的.planner) && 是字串陣列(存的.executor)) {
        const 清單 = { planner: 存的.planner, executor: 存的.executor }
        await update($, agy快照, 舊 => (舊.orchestratorModels.planner.length ? 舊 : { ...舊, orchestratorModels: 清單 }))
      }
    } catch {
      // 沒存過或存放區無法使用：等第一次抓到說明頁
    }

    // 重新載入 mod 時若正好在重讀，「更新中…」會留在狀態裡，開場先清掉
    if (await read($, 更新中)) await update($, 更新中, () => false)

    // 開場讀一次 Codex（只讀檔案）；agy 只檢查有沒有安裝，不啟動程式（每次約 1～2 秒），
    // 額度與模型等狀態列或側邊面板第一次打開時才讀；關掉的那一家兩者都跳過
    await 輪詢($, true, false)
    await 偵測agy安裝($)
    // agy 的工作狀態只讀紀錄檔、不啟動程式，開場也先看一次
    if ((await read($, agy快照)).isInstalled) await 檢查agy工作($)
    // 重新載入後狀態還在：橫列原本開著就接著定時檢查
    if (await read($, 顯示橫列)) await 切換橫列($, true)

    return next(e)
  })

  // Claude 執行 codex exec（把任務交給 Codex、含圖片工具）時自動顯示狀態列
  const 是Codex指令 = (指令: string) => /\bcodex(\.ps1|\.cmd)?\s+exec\b/.test(指令)
  // agy -p／--print／--prompt 是無頭模式；agy usage、--prompt-interactive 不算
  const 是agy指令 = (指令: string) => /\bagy(\.exe)?\b.*\s(-p|--print|--prompt)(?![\w-])/.test(指令)
  // 兩者都會自動叫出狀態列；工作中與否由各自的紀錄檔判斷，背景執行也看得到。側邊面板關掉的那一家不叫出
  // codex exec 沒登入時馬上印 Not logged in 就結束、不留對話紀錄，只能從指令輸出看出來（背景執行的看不到，要等查額度）
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const 開關 = await read($, 啟用)
    if ((開關.codex && 是Codex指令(e.command)) || (開關.agy && 是agy指令(e.command))) await 切換橫列($, true)
    const 結果 = await next(e)
    if (開關.codex && 是Codex指令(e.command)) await 檢查Codex交辦結果($, JSON.stringify(結果))
    return 結果
  })
  on('tool.call', { tool: 'PowerShell' }, async ($, e, next) => {
    const 開關 = await read($, 啟用)
    if ((開關.codex && 是Codex指令(e.command)) || (開關.agy && 是agy指令(e.command))) await 切換橫列($, true)
    const 結果 = await next(e)
    if (開關.codex && 是Codex指令(e.command)) await 檢查Codex交辦結果($, JSON.stringify(結果))
    return 結果
  })

  on('command.run', { command: 'cli-panel' }, async $ => {
    await 切換橫列($, true)
    return { text: 中英('Codex 與 Antigravity 狀態列已顯示在輸入框上方。', 'The Codex and Antigravity status bar is now shown above the prompt.') }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // 沒叫出來、或問卷佔用橫列時都不畫
    if (e.props.hasSurvey || !(await read($, 顯示橫列))) return next(e)

    const 元件 = $.ui.resolve(e)
    const { Box, Text, Button } = 元件
    // 元件表會補齊所有元件名稱，終端機的 Svg 畫成空白，不能用 'Svg' in 元件 判斷
    const 能畫圖 = e.surface !== 'terminal'
    // 讀語言讓切換時跟著重畫，也同步給畫面裡呼叫的 中英()
    目前語言 = await read($, 語言)
    // 側邊面板關掉的那一家當成沒安裝，不畫
    const 開關 = await read($, 啟用)
    const 讀到的Codex = await read($, 快照)
    const 讀到的agy = await read($, agy快照)
    const 狀態 = { ...讀到的Codex, isInstalled: 讀到的Codex.isInstalled && 開關.codex }
    const agy = { ...讀到的agy, isInstalled: 讀到的agy.isInstalled && 開關.agy }

    // 有安裝的每一家一段：額度圓環 LOGO 加上模型或工作狀態，全部靠左；齒輪與 ✕ 靠右
    // 終端機等沒有 Svg 的介面畫不出圓環，改在右邊顯示額度說明文字
    const 額度說明: string[] = []
    if (狀態.isInstalled) 額度說明.push(...GPT圖示資料(狀態).說明)
    if (agy.isInstalled) 額度說明.push(...AGY圖示資料(agy).說明)
    const 段落們 = 左側段落們(狀態, agy)
    const 空白提示 =
      !開關.codex && !開關.agy
        ? 中英('Codex 與 Agy 都已在側邊面板關閉', 'Codex and Agy are both turned off in the side panel')
        : 中英('沒有偵測到 Codex 或 Agy', 'Codex or Agy not detected')

    return (
      <Box flexDirection="row" alignItems="center" gap={1} width="100%">
        {/* 左邊多留 xs 的內距（使用者看過不加、加 2px、加 xs 三種，選了 xs）；
            撐滿剩下的空間，放不下時截短最後一段的文字，不擠到按鈕 */}
        <Box flexDirection="row" alignItems="center" gap="sm" flexGrow={1} flexShrink={1} minWidth={0} paddingLeft="xs">
          {段落們.length === 0 && <Text dimColor size="footnote">{空白提示}</Text>}
          {段落們.map((段, 序) => (
            <Box key={`hud-${序}`} flexDirection="row" alignItems="center" gap="sm" flexShrink={序 === 段落們.length - 1 ? 1 : 0} minWidth={0}>
              {序 > 0 && <Text dimColor size="footnote">{'  |  '}</Text>}
              {能畫圖 && 'Svg' in 元件 && (
                // 寬高都要指定，只給寬度時高度會沿用圖檔原本的尺寸
                // 不加 isInteractive：那會改用內嵌框架畫，畫面重畫時框架重新載入，滑鼠移到按鈕上會閃動；一般圖片也能跑呼吸動畫
                <元件.Svg
                  source={單一圖示圖(段.種類 === 'GPT' ? GPT圖示資料(狀態) : AGY圖示資料(agy), 圖示大小)}
                  alt={(段.種類 === 'GPT' ? GPT圖示資料(狀態) : AGY圖示資料(agy)).說明.join(中英('，', ', '))}
                  width={圖示大小}
                  height={圖示大小}
                />
              )}
              {/* 工作中：綠點加上經過時間，時間交給 elapsed.tsx 在畫面那端每秒自己跳，mod 不用每秒重畫（重畫會讓按鈕閃動）；
                  沒有 Client 的介面只顯示「工作中」 */}
              {段.工作中 && 段.開始時間 != null && 'Client' in 元件 ? (
                <Box flexDirection="row" alignItems="center" gap={0} flexShrink={1} minWidth={0}>
                  <Text size="footnote" color={每週色}>● </Text>
                  <元件.Client
                    key={`hud-time-${段.種類}`}
                    module="./elapsed.tsx"
                    props={{ 前綴: 段.主文字, 開始時間: 段.開始時間, 字級: 'footnote', 暗色: false }}
                  />
                </Box>
              ) : (
                // 和設計稿一致：模型名稱一般顏色，推理深度暗色，字級小一號
                <Text size="footnote" wrap="truncate">
                  {段.工作中 ? <Text color={每週色}>● </Text> : ''}
                  {段.未登入 ? <Text color="red">{段.主文字}</Text> : 段.主文字}
                  {段.副文字 ? <Text dimColor>{` ${段.副文字}`}</Text> : ''}
                </Text>
              )}
            </Box>
          ))}
        </Box>
        {!能畫圖 && 段落們.length > 0 && <Text dimColor>{額度說明.join(中英('，', ', '))}</Text>}
        {/* 按鈕沒有圖示屬性：用齒輪與 ✕ 字元當圖示（齒輪加文字樣式選擇符，避免變成彩色 emoji），齒輪字級放大才和 ✕ 平衡。
            不用 role="dismiss"：桌面版會把整列改成提示樣式，按鈕被擠到右上角，無法上下置中 */}
        {/* 三個按鈕包在同一個無間距的 Box，讓重新整理、齒輪與 ✕ 靠在一起（使用者選的 H1 設計） */}
        {/* 終端機改用中文字：↻ ⚙ ✕ 在終端機畫出的寬度和算的不同，按鈕可點的位置會跑掉 */}
        <Box flexDirection="row" alignItems="center" gap={能畫圖 ? 0 : 1}>
          <Button key="cli-refresh" label={中英('重新整理', 'Refresh')} plain dimColor onPress={() => void 全部重讀($)}>
            <Text>{能畫圖 ? '↻' : 中英('重整', 'Refresh')}</Text>
          </Button>
          <Button key="cli-settings" label={中英('打開 CLI 狀態面板', 'Open the CLI Status panel')} plain dimColor onPress={() => void $.ui.open({ id: 面板, title: 面板標題() })}>
            {能畫圖 ? <Text size="heading">{'⚙︎'}</Text> : <Text>{中英('設定', 'Settings')}</Text>}
          </Button>
          <Button key="cli-hide" label={中英('關閉 CLI 狀態列', 'Hide the CLI status bar')} plain dimColor onPress={() => 切換橫列($, false)}>
            <Text>{能畫圖 ? '✕' : 中英('關閉', 'Close')}</Text>
          </Button>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: 面板 }, async ($, e) => {
    const 元件 = $.ui.resolve(e)
    const { Box, Text, Select, Progress, Button } = 元件
    // 同 HUD：終端機的 Svg 畫成空白
    const 能畫圖 = e.surface !== 'terminal'
    目前語言 = await read($, 語言)
    const 狀態 = await read($, 快照)
    const agy = await read($, agy快照)
    const 開關 = await read($, 啟用)
    const 正在更新 = await read($, 更新中)
    const 目前實況 = await read($, 實況)
    const 正在更新Codex = await read($, 更新Codex中)
    const 自己 = await read($, 面板版本)

    // 沒開過狀態列就直接開面板時，第一次畫面板才全部重讀一次；讀完寫入狀態，面板會跟著重畫
    // 放進計時器：全部重讀一開始就寫入「更新中…」，畫面繪製當下不能寫狀態
    if (!agy已讀取) {
      agy已讀取 = true
      $.clock.after(0, () => void 全部重讀($))
    }

    // 卡片標題：和 HUD 一樣的額度圓環 LOGO，旁邊是名稱與狀態；終端機等沒有 Svg 的介面只顯示文字
    // 工作中帶開始時間：「已執行 1:23」交給 elapsed.tsx 在畫面那端每秒自己跳，面板不用每秒重畫
    const 卡片標題 = (名稱: string, 資料: 圖示資料, 狀態文字: string, 開始時間: number | null = null) => (
      <Box key={`${名稱}-title`} flexDirection="row" alignItems="center" gap="md">
        {/* 不加 isInteractive，理由同 HUD：避免重畫時內嵌框架重新載入而閃動 */}
        {能畫圖 && 'Svg' in 元件 && <元件.Svg source={單一圖示圖(資料, 44)} alt={資料.說明.join(中英('，', ', '))} width={44} height={44} />}
        <Box flexDirection="column">
          <Text bold>{名稱}</Text>
          {開始時間 !== null && 'Client' in 元件 ? (
            <元件.Client
              key={`${名稱}-time`}
              module="./elapsed.tsx"
              props={{ 前綴: 中英('工作中 · 已執行', 'Working ·'), 開始時間, 字級: 'caption', 暗色: true }}
            />
          ) : (
            <Text dimColor size="caption">{狀態文字}</Text>
          )}
        </Box>
      </Box>
    )

    // 工作中的大概進度，接在近期任務裡工作中那一筆的下面
    const Codex進度 = 目前實況.codexMessage ? `${中英('最新：', 'Latest: ')}${目前實況.codexMessage}` : ''
    const agy進度 = 目前實況.agyReplies > 0 ? 中英(`已回應 ${目前實況.agyReplies} 次`, `${目前實況.agyReplies} replies so far`) : ''

    // 兩家統一寫法：工作中顯示已執行幾分幾秒（沒有 Client 的介面只寫「工作中」），閒置顯示上次工作時間
    const Codex開始時間 = 狀態.isWorking ? 狀態.startedAt : null
    const 狀態說明 = 狀態.isWorking
      ? 中英('工作中', 'Working')
      : 狀態.lastWorkAt === null
        ? 中英('閒置', 'Idle')
        : `${中英('閒置 · 上次工作', 'Idle · last worked')} ${月日時分(狀態.lastWorkAt)}`

    const agy開始時間 = agy.isWorking ? agy.startedAt : null
    const agy狀態說明 =
      agy.isWorking
        ? 中英('工作中', 'Working')
        : agy.lastWorkAt === null
          ? 中英('閒置', 'Idle')
          : `${中英('閒置 · 上次工作', 'Idle · last worked')} ${月日時分(agy.lastWorkAt)}`

    // 開著又有安裝的才畫完整卡片；關掉的那一家只畫一張帶開關的小卡片，方便再打開
    const 顯示Codex = 開關.codex && 狀態.isInstalled
    const 顯示agy = 開關.agy && agy.isInstalled
    const 都沒安裝 = 開關.codex && 開關.agy && !狀態.isInstalled && !agy.isInstalled

    // 縮小成小視窗時只看圖示與狀態
    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column" gap="sm">
          {!顯示Codex && !顯示agy && (
            <Text dimColor>{都沒安裝 ? 中英('沒有偵測到 Codex 或 Antigravity', 'Codex or Antigravity not detected') : 中英('沒有開啟的工具', 'No tools turned on')}</Text>
          )}
          {顯示Codex && 卡片標題('Codex', GPT圖示資料(狀態), 狀態說明, Codex開始時間)}
          {顯示agy && 卡片標題('Antigravity', AGY圖示資料(agy), agy狀態說明, agy開始時間)}
        </Box>
      )
    }

    // 卡片裡每一區的小標題：左邊是區名，右邊是這一區的補充資訊（沒有就空著）
    const 區塊標題 = (key: string, 標題: string, 補充: string) => (
      <Box key={key} flexDirection="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap="sm">
        <Text bold size="caption">{標題}</Text>
        {補充 ? <Text dimColor size="caption">{補充}</Text> : ''}
      </Box>
    )

    // 使用開關：關掉後不檢查、不讀檔、不跑程式，HUD 也不顯示
    const 開關選單 = (哪家: 'codex' | 'agy') => (
      <Select
        key={`${哪家}-enabled`}
        label={中英('使用', 'Enabled')}
        options={[
          { value: 'on', label: 中英('開', 'On') },
          { value: 'off', label: 中英('關（不檢查、不顯示，最省資源）', 'Off (no checks, hidden, lightest)') },
        ]}
        value={開關[哪家] ? 'on' : 'off'}
        onSelect={值 => {
          const 開 = 值 === 'on'
          if (開 !== 開關[哪家]) void 切換使用($, 哪家, 開)
        }}
      />
    )

    // 近期任務：每筆兩行，交辦內容的第一行，下面是開始時間與狀態；新的在前
    // 工作中那一筆：標題前加順時針轉圈圖示（沒有 Svg 的介面改用綠點），下面多一行大概進度
    // 整筆是一個按鈕，點了開啟任務紀錄面板；key 用任務編號，畫面重畫後仍認得是同一筆
    const 近期任務清單 = (哪家: 'codex' | 'agy', 任務們: RecentTask[], 最新進度: string) => (
      <Box key={`${哪家}-recent`} flexDirection="column" gap="sm">
        {區塊標題(`${哪家}-recent-title`, 中英('近期任務', 'Recent tasks'), '')}
        {任務們.length === 0 && <Text dimColor size="caption">{中英('還沒有任務紀錄', 'No tasks yet')}</Text>}
        {任務們.map(任務 => {
          const 工作中 = 任務.status === 'working'
          let 狀態文字 = 中英('未完成', 'Not finished')
          if (工作中) 狀態文字 = 中英('工作中', 'Working')
          else if (任務.status === 'done') {
            狀態文字 = 任務.durationMs === null ? 中英('完成', 'Done') : `${中英('完成 · 用時', 'Done · took')} ${用時文字(任務.durationMs)}`
          }
          // 工作中剛開始時交辦內容可能還沒寫進紀錄，稍後會補上
          const 標題 = 任務.title || (工作中 ? 中英('（讀取交辦內容中…）', '(Reading the prompt…)') : 中英('（看不到交辦內容）', '(Prompt not available)'))
          return (
            <Button key={`${哪家}-recent-${任務.id}`} label={`${中英('查看任務紀錄：', 'View task log: ')}${標題}`} plain onPress={() => void 開啟任務紀錄($, 哪家, 任務)}>
              <Box flexDirection="column">
                <Box flexDirection="row" alignItems="center" gap="sm" minWidth={0}>
                  {工作中 && (能畫圖 && 'Svg' in 元件 ? (
                    <元件.Svg key={`${哪家}-spinner`} source={轉圈圖示} alt={中英('工作中', 'Working')} width={轉圈大小} height={轉圈大小} />
                  ) : (
                    <Text size="caption" color={每週色}>●</Text>
                  ))}
                  <Box flexShrink={1} minWidth={0}>
                    <Text size="caption" wrap="truncate">{標題}</Text>
                  </Box>
                </Box>
                <Text dimColor size="caption">{`${月日時分(任務.startedAt)} · ${狀態文字}`}</Text>
                {工作中 && 最新進度 ? <Text dimColor size="caption" wrap="truncate">{最新進度}</Text> : ''}
              </Box>
            </Button>
          )
        })}
      </Box>
    )

    const 關閉卡片 = (名稱: string, 哪家: 'codex' | 'agy') => (
      <Box key={`${哪家}-off-card`} flexDirection="column" gap="sm" borderStyle="round" padding="md">
        <Box flexDirection="column">
          <Text bold>{名稱}</Text>
          <Text dimColor size="caption">{中英('已關閉 · 不檢查也不顯示在 HUD', 'Off · not checked or shown in the status bar')}</Text>
        </Box>
        {開關選單(哪家)}
      </Box>
    )

    // ===== Codex 卡片 =====

    // 下拉選單選項：最前面放「Codex 預設」（選它會刪掉設定檔裡那一行，和 agy 的選單相同）
    // 目前值若不在清單中也要列出，避免選單顯示錯值
    const 模型選項 = [{ value: Codex預設, label: 中英('（Codex 預設）', '(Codex default)') }]
    // 選單顯示和狀態列一樣的寫法（GPT 6.2 Sol、Ultra），寫入設定檔的值仍是原本的代號
    for (const 項 of 狀態.models) 模型選項.push({ value: 項.slug, label: Codex顯示名稱(項.slug) })
    if (!模型選項.some(項 => 項.value === 狀態.model)) 模型選項.push({ value: 狀態.model, label: Codex顯示名稱(狀態.model) })

    const 目前模型 = 狀態.models.find(項 => 項.slug === 狀態.model)
    const 可用等級 = 目前模型 ? 目前模型.efforts : ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']
    const 推理選項 = [{ value: Codex預設, label: 中英('（Codex 預設）', '(Codex default)') }]
    for (const 等級 of 可用等級) 推理選項.push({ value: 等級, label: Codex顯示名稱(等級) })
    if (!推理選項.some(項 => 項.value === 狀態.effort)) 推理選項.push({ value: 狀態.effort, label: Codex顯示名稱(狀態.effort) })

    // 卡片由上到下分四區：狀態（標題列，使用開關靠右）→ 額度 → 近期任務 → 設定；
    // 每區一個小標題，標題右邊放這一區的補充資訊（更新時間、版本）
    const Codex卡片 = (
      <Box key="codex-card" flexDirection="column" gap="xl" borderStyle="round" padding="md">
        {/* 沒登入的提示緊貼在標題列下方（使用者選的位置），和下面各區保持原本的大間距 */}
        <Box key="codex-head-area" flexDirection="column" gap="xs">
          <Box key="codex-head" flexDirection="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap="sm">
            {卡片標題('Codex', GPT圖示資料(狀態), 狀態說明, Codex開始時間)}
            {開關選單('codex')}
          </Box>
          {狀態.signedOut && (
            <Text color="red">{中英('未登入：在終端機執行 codex login，完成後按 ↻ 重新整理', 'Not signed in: run codex login in a terminal, then press ↻ Refresh')}</Text>
          )}
        </Box>

        {/* Plus 有 5 小時與每週兩條，Pro 只有每週一條；顏色和 HUD 圓環一致；重置時間併在長條右邊的數值裡 */}
        <Box key="codex-quota" flexDirection="column" gap="xs">
          {區塊標題('codex-quota-title', 中英('額度', 'Usage'), 狀態.quotaUpdatedAt !== null ? `${中英('更新於', 'Updated')} ${月日時分(狀態.quotaUpdatedAt)}` : '')}
          {狀態.quotas.length === 0 ? (
            <Text dimColor size="caption">{中英('還沒有額度資料，按 ↻ 重新整理查詢', 'No usage data yet; press ↻ Refresh')}</Text>
          ) : (
            狀態.quotas.map(視窗 => (
              <Progress
                key={`quota-${視窗.windowMinutes ?? 'x'}`}
                label={週期名稱(視窗.windowMinutes)}
                value={剩餘百分比(視窗)}
                max={100}
                valueText={
                  視窗.resetsAt !== null
                    ? 中英(`剩 ${剩餘百分比(視窗)}% · 重置 ${月日時分(視窗.resetsAt)}`, `${剩餘百分比(視窗)}% left · resets ${月日時分(視窗.resetsAt)}`)
                    : 中英(`剩 ${剩餘百分比(視窗)}%`, `${剩餘百分比(視窗)}% left`)
                }
                color={視窗.windowMinutes !== null && 視窗.windowMinutes < 1440 ? 五小時色 : 每週色}
              />
            ))
          )}
        </Box>

        {近期任務清單('codex', 狀態.recentTasks, Codex進度)}

        {/* 設定：小標題右邊是版本，有新版時旁邊放更新按鈕；工作中不給按（檔案被占用會失敗），更新期間顯示更新中 */}
        <Box key="codex-settings" flexDirection="column" gap="xs">
          <Box key="codex-settings-title" flexDirection="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap="sm">
            <Text bold size="caption">{中英('設定', 'Settings')}</Text>
            {狀態.version !== '' && (
              <Box flexDirection="row" alignItems="center" flexWrap="wrap" gap="sm">
                <Text dimColor size="caption">
                  {`Codex ${中英('版本', 'version')} ${狀態.version}`}
                  {有新版(狀態.version, 狀態.latestVersion)
                    ? ` · ${中英('有新版', 'new version')} ${狀態.latestVersion}`
                    : 狀態.latestVersion
                      ? ` · ${中英('已是最新', 'up to date')}`
                      : ''}
                </Text>
                {有新版(狀態.version, 狀態.latestVersion) &&
                  (正在更新Codex ? (
                    <Text dimColor size="caption">{中英('更新中…', 'Updating…')}</Text>
                  ) : 狀態.isWorking ? (
                    <Text dimColor size="caption">{中英('（任務結束後才能更新）', '(Update after the task ends)')}</Text>
                  ) : (
                    <Button key="codex-update" label={`${中英('更新到', 'Update to')} ${狀態.latestVersion}`} onPress={() => void 更新Codex($)} />
                  ))}
              </Box>
            )}
          </Box>
          {/* 三個選單排成一列，放不下時自動換行 */}
          <Box key="codex-selects" flexDirection="row" flexWrap="wrap" gap="sm">
        <Select
          key="model"
          label={中英('模型', 'Model')}
          options={模型選項}
          value={狀態.model}
          onSelect={值 => {
            if (值 === 狀態.model) return
            const 變更: { 鍵: string; 值: string | null }[] = [{ 鍵: 'model', 值: 值 === Codex預設 ? null : 值 }]
            // 新模型不支援目前推理深度時，改用它支援的最高等級；推理深度是 Codex 預設時不動
            const 新模型 = 狀態.models.find(項 => 項.slug === 值)
            if (新模型 && 新模型.efforts.length && 狀態.effort !== Codex預設 && !新模型.efforts.includes(狀態.effort)) {
              變更.push({ 鍵: 'model_reasoning_effort', 值: 新模型.efforts[新模型.efforts.length - 1] ?? 狀態.effort })
            }
            void 寫入設定($, 變更)
          }}
        />
        <Select
          key="effort"
          label={中英('深度', 'Effort')}
          options={推理選項}
          value={狀態.effort}
          onSelect={值 => {
            if (值 !== 狀態.effort) void 寫入設定($, [{ 鍵: 'model_reasoning_effort', 值: 值 === Codex預設 ? null : 值 }])
          }}
        />
        <Select
          key="fast"
          label={中英('快速', 'Fast')}
          options={[
            { value: 'on', label: 中英('開（較快，較耗額度）', 'On (faster, uses more usage)') },
            { value: 'off', label: 中英('關', 'Off') },
          ]}
          value={狀態.isFast ? 'on' : 'off'}
          onSelect={值 => {
            const 開 = 值 === 'on'
            if (開 !== 狀態.isFast) void 寫入設定($, [{ 鍵: 'service_tier', 值: 開 ? 'priority' : null }])
          }}
        />
          </Box>
          <Text dimColor size="caption">{中英('寫入 ~/.codex/config.toml，Codex 開新對話才套用', 'Writes ~/.codex/config.toml; Codex applies it in a new conversation')}</Text>
        </Box>
        {狀態.error !== null && <Text color="red">{中英('讀取失敗：', 'Read failed: ')}{狀態.error}</Text>}
      </Box>
    )

    // ===== agy 卡片 =====

    // Gemini 額度畫長條（5 小時在前）；其他群組（Claude／GPT）每組一行文字帶過
    const Gemini額度: AgyQuota[] = []
    for (const 標籤 of ['Gemini 5 小時', 'Gemini 每週']) {
      const 額度 = agy.quotas.find(項 => 項.label === 標籤)
      if (額度) Gemini額度.push(額度)
    }
    // 每組都照 5 小時、每週的順序排，和上面的 Gemini 長條一致（agy usage 輸出是每週在前）
    const 其他額度: Record<string, string[]> = {}
    for (const 週期 of ['5 小時', '每週']) {
      for (const 額度 of agy.quotas) {
        const 結果 = 額度.label.match(/^(.*) (5 小時|每週)$/)
        if (!結果 || 結果[2] !== 週期 || 結果[1] === 'Gemini') continue
        const 群組 = 結果[1] ?? ''
        if (!其他額度[群組]) 其他額度[群組] = []
        其他額度[群組].push(`${agy額度名稱(週期)} ${額度.remainingPercent}%`)
      }
    }

    // 模型選單：同一模型的各推理深度只列一次，最前面放「agy 預設」；目前值不在清單中也要列出
    // 沒設定模型時，用 agy 回報的實際模型決定推理深度選單與要不要顯示 Orchestrator 選單
    // agy models 的 Orchestrator (Neon)、(Carbon)、(Argon)… 合併成一列「Orchestrator」，和 agy 的 /model、桌面版一樣，決策模型在下面另外選
    const agy目前 = 拆解agy模型(agy.model || agy.defaultModel)
    const agy模型值 = agy.model ? (agy目前.模型.startsWith('Orchestrator') ? 'Orchestrator' : agy目前.模型) : ''
    const agy模型選項 = [
      {
        value: '',
        label: agy.defaultModel
          ? 中英(`（Antigravity 預設：${agy.defaultModel}）`, `(Antigravity default: ${agy.defaultModel})`)
          : 中英('（Antigravity 預設）', '(Antigravity default)'),
      },
    ]
    for (const 標籤 of agy.models) {
      let 名稱 = 拆解agy模型(標籤).模型
      if (名稱.startsWith('Orchestrator')) 名稱 = 'Orchestrator'
      if (!agy模型選項.some(項 => 項.value === 名稱)) agy模型選項.push({ value: 名稱, label: 名稱 })
    }
    if (agy.model && !agy模型選項.some(項 => 項.value === agy模型值)) agy模型選項.push({ value: agy模型值, label: agy模型值 })

    // 推理深度選單：目前模型有的深度，由淺到深
    const agy深度選項: { value: string; label: string }[] = []
    for (const 深度 of agy推理深度) {
      if (agy.models.includes(`${agy目前.模型} (${深度})`)) agy深度選項.push({ value: 深度, label: 深度 })
    }

    // Orchestrator 的決策、執行各一組「模型＋推理深度」選單
    const 協調選單 = (角色: keyof typeof 協調角色) => {
      const 設定 = 協調角色[角色]
      const 可選 = agy.orchestratorModels[角色]
      const 預設模型 = 可選[0] ?? ''
      const 目前標籤 = agy[角色]
      const 目前 = 拆解agy模型(目前標籤)

      // 模型：官方列出可擔任這個角色、而且帳號用得到的模型；還沒抓到說明頁時只有「agy 預設」
      const 模型選項 = [
        {
          value: '',
          label: 預設模型
            ? 中英(`（Antigravity 預設：${預設模型}）`, `(Antigravity default: ${預設模型})`)
            : 中英('（Antigravity 預設）', '(Antigravity default)'),
        },
      ]
      for (const 名稱 of 可選) {
        if (agy.models.some(標籤 => 拆解agy模型(標籤).模型 === 名稱)) 模型選項.push({ value: 名稱, label: 名稱 })
      }
      if (目前標籤 && !模型選項.some(項 => 項.value === 目前.模型)) 模型選項.push({ value: 目前.模型, label: 目前.模型 })

      // 推理深度：沒設定時列預設模型的深度，最前面放「agy 預設」（官方沒公開預設是哪一級）
      const 深度模型 = 目前標籤 ? 目前.模型 : 預設模型
      const 深度選項 = 目前標籤 ? [] : [{ value: '', label: 中英('（Antigravity 預設）', '(Antigravity default)') }]
      for (const 深度 of agy推理深度) {
        if (agy.models.includes(`${深度模型} (${深度})`)) 深度選項.push({ value: 深度, label: 深度 })
      }

      return (
        <Box key={`agy-${角色}-row`} flexDirection="row" flexWrap="wrap" gap="sm">
          <Select
            key={`agy-${角色}`}
            label={設定.名稱()}
            options={模型選項}
            value={目前標籤 ? 目前.模型 : ''}
            onSelect={值 => {
              if (值 === (目前標籤 ? 目前.模型 : '')) return
              // 只接受清單裡的模型；選「agy 預設」就刪掉這個鍵
              const 標籤 = 值 ? 挑選agy標籤(agy.models, 值, 目前.深度) : ''
              if (值 && !標籤) return
              void 寫入agy設定($, 角色, 標籤)
            }}
          />
          {深度選項.some(項 => 項.value) && (
            <Select
              key={`agy-${角色}-effort`}
              label={中英('深度', 'Effort')}
              options={深度選項}
              value={目前.深度}
              onSelect={值 => {
                const 標籤 = `${深度模型} (${值})`
                if (值 && 值 !== 目前.深度 && agy.models.includes(標籤)) void 寫入agy設定($, 角色, 標籤)
              }}
            />
          )}
        </Box>
      )
    }

    // 排法和 Codex 卡片相同：狀態（使用開關靠右）→ 額度 → 近期任務 → 設定
    const agy卡片 = (
      <Box key="agy-card" flexDirection="column" gap="xl" borderStyle="round" padding="md">
        <Box key="agy-head-area" flexDirection="column" gap="xs">
          <Box key="agy-head" flexDirection="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap="sm">
            {卡片標題('Antigravity', AGY圖示資料(agy), agy狀態說明, agy開始時間)}
            {開關選單('agy')}
          </Box>
          {agy.signedOut && (
            <Text color="red">{中英('未登入：在終端機執行 agy login，完成後按 ↻ 重新整理', 'Not signed in: run agy login in a terminal, then press ↻ Refresh')}</Text>
          )}
        </Box>

        {/* Gemini 額度畫長條，重置時間併在數值裡；Claude／GPT 每組一行文字接在下面 */}
        <Box key="agy-quota" flexDirection="column" gap="xs">
          {區塊標題('agy-quota-title', 中英('額度', 'Usage'), agy.quotaUpdatedAt !== null ? `${中英('更新於', 'Updated')} ${月日時分(agy.quotaUpdatedAt)}` : '')}
          {Gemini額度.length === 0 && Object.keys(其他額度).length === 0 && (
            <Text dimColor size="caption">{中英('還沒有額度資料，按 ↻ 重新整理查詢', 'No usage data yet; press ↻ Refresh')}</Text>
          )}
          {Gemini額度.map(額度 => (
            <Progress
              key={`agy-${額度.label}`}
              label={agy額度名稱(額度.label.replace(/^Gemini /, ''))}
              value={額度.remainingPercent}
              max={100}
              valueText={
                額度.resetsAt === null
                  ? 中英(`剩 ${額度.remainingPercent}% · 尚未使用`, `${額度.remainingPercent}% left · not used yet`)
                  : 中英(`剩 ${額度.remainingPercent}% · 重置 ${月日時分(額度.resetsAt)}`, `${額度.remainingPercent}% left · resets ${月日時分(額度.resetsAt)}`)
              }
              color={額度.label === 'Gemini 5 小時' ? 五小時色 : 每週色}
            />
          ))}
          {Object.keys(其他額度).map(群組 => (
            <Text key={`agy-other-${群組}`} dimColor size="caption">
              {群組}
              {中英('：', ': ')}
              {(其他額度[群組] ?? []).join(中英('・', ' · '))}
            </Text>
          ))}
        </Box>

        {近期任務清單('agy', agy.recentTasks, agy進度)}

        <Box key="agy-settings" flexDirection="column" gap="xs">
          {區塊標題(
            'agy-settings-title',
            中英('設定', 'Settings'),
            agy.version !== '' ? 中英(`Antigravity 版本 ${agy.version} · 會自動在背景更新`, `Antigravity version ${agy.version} · updates itself in the background`) : '',
          )}
          <Box key="agy-selects" flexDirection="row" flexWrap="wrap" gap="sm">
        <Select
          key="agy-model"
          label={中英('模型', 'Model')}
          options={agy模型選項}
          value={agy模型值}
          onSelect={值 => {
            if (值 === agy模型值) return
            // 只接受清單裡的模型；選「agy 預設」就刪掉 model 鍵
            let 標籤 = 值 ? 挑選agy標籤(agy.models, 值, agy目前.深度) : ''
            // Orchestrator：model 鍵仍要寫完整名稱（只寫 Orchestrator 會被當成 Gemini 4 Neon），挑跟決策模型同名的，
            // 例如 Gemini 4 Carbon → Orchestrator (Carbon)；沒有同名的（Claude Opus 5.5）就用第一個，實際決策模型以 orchestrator.planner 為準
            if (值 === 'Orchestrator') {
              const 決策 = 拆解agy模型(agy.planner).模型 || agy.orchestratorModels.planner[0] || ''
              const 候選 = agy.models.filter(項 => 項.startsWith('Orchestrator ('))
              標籤 = 候選.find(項 => 決策.endsWith(` ${項.match(/^Orchestrator \((.+)\)$/)?.[1]}`)) ?? 候選[0] ?? ''
            }
            if (值 && !標籤) return
            void 寫入agy設定($, 'model', 標籤)
          }}
        />
        {agy深度選項.length > 0 && (
          <Select
            key="agy-effort"
            label={中英('深度', 'Effort')}
            options={agy深度選項}
            value={agy目前.深度}
            onSelect={值 => {
              const 標籤 = `${agy目前.模型} (${值})`
              if (值 !== agy目前.深度 && agy.models.includes(標籤)) void 寫入agy設定($, 'model', 標籤)
            }}
          />
        )}
          </Box>
          {agy目前.模型.startsWith('Orchestrator') && (
            <Box key="agy-orchestrator" flexDirection="column" gap="sm" paddingLeft="md">
              <Text dimColor size="caption">{中英('Orchestrator：決策模型負責規劃，執行模型負責動手', 'Orchestrator: the planner model plans, the executor model does the work')}</Text>
              {協調選單('planner')}
              {協調選單('executor')}
              {agy.orchestratorPageUnreadable && (
                <Text dimColor size="caption">
                  {中英(
                    '看不懂官方模型說明頁（可能改版了），決策／執行選單沿用上次抓到的清單',
                    'Cannot parse the official models page (it may have changed); the planner / executor menus keep the last list',
                  )}
                </Text>
              )}
            </Box>
          )}
          <Text dimColor size="caption">
            {中英('寫入 ~/.gemini/antigravity-cli/settings.json，Antigravity 下次執行就套用', 'Writes ~/.gemini/antigravity-cli/settings.json; Antigravity applies it on the next run')}
          </Text>
        </Box>
        {agy.error !== null && <Text color="red">{中英('讀取失敗：', 'Read failed: ')}{agy.error}</Text>}
      </Box>
    )

    // 開著的只顯示有安裝的那幾家，每家一張圓角卡片；關掉的顯示帶開關的小卡片
    return (
      <Box flexDirection="column" gap="md">
        {/* 最上方一列：右邊是重新整理按鈕（使用者選的 P1 設計）；左邊是 cli-panel 版本，有新版時旁邊放更新按鈕，重讀期間改顯示「更新中…」 */}
        <Box flexDirection="row" alignItems="center" justifyContent="space-between">
          {正在更新 || 自己.isUpdating ? (
            <Text dimColor size="caption">{中英('更新中…', 'Updating…')}</Text>
          ) : (
            <Box flexDirection="row" alignItems="center" flexWrap="wrap" gap="sm">
              <Text dimColor size="caption">
                {自己.version === '' ? '' : `cli-panel ${自己.version}`}
                {有新版(自己.version, 自己.latestVersion) ? ` · ${中英('有新版', 'new version')} ${自己.latestVersion}` : ''}
              </Text>
              {有新版(自己.version, 自己.latestVersion) && (
                <Button key="panel-update" label={`${中英('更新到', 'Update to')} ${自己.latestVersion}`} onPress={() => void 更新面板($)} />
              )}
            </Box>
          )}
          <Button key="pane-refresh" label={中英('重新整理', 'Refresh')} plain dimColor onPress={() => void 全部重讀($)}>
            <Text size="caption">{中英('↻ 重新整理', '↻ Refresh')}</Text>
          </Button>
        </Box>
        {都沒安裝 && <Text dimColor>{中英('沒有偵測到 Codex 或 Antigravity。安裝後開新對話就會出現。', 'Codex or Antigravity not detected. Install one and start a new conversation.')}</Text>}
        {開關.codex ? 顯示Codex && Codex卡片 : 關閉卡片('Codex', 'codex')}
        {開關.agy ? 顯示agy && agy卡片 : 關閉卡片('Antigravity', 'agy')}
        {/* 最下面一張 cli-panel 自己的設定卡片：語言選單放上方一列的小字旁不協調，使用者看過後選了獨立卡片；
            名稱帶 cli-panel，和兩家卡片裡的「設定」區分開；選項用各語言自己的寫法，看不懂目前語言也找得到 */}
        <Box key="panel-settings-card" flexDirection="column" gap="sm" borderStyle="round" padding="md">
          <Text bold>{中英('cli-panel 設定', 'cli-panel settings')}</Text>
          <Select
            key="pane-language"
            label={中英('語言', 'Language')}
            options={[
              { value: 'zh', label: '繁體中文' },
              { value: 'en', label: 'English' },
            ]}
            value={目前語言}
            onSelect={值 => {
              if (值 !== 目前語言 && (值 === 'zh' || 值 === 'en')) void 設定語言($, 值)
            }}
          />
        </Box>
      </Box>
    )
  })

  // 任務紀錄面板：上面是任務名稱、開始時間與狀態；Codex 再列交辦內容、進度說明、改過的檔案
  on('ui.render', { component: 'Pane', requestId: 紀錄面板 }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    目前語言 = await read($, 語言)
    const 紀錄 = await read($, 任務紀錄)
    if (!紀錄) return <Text dimColor>{中英('在 CLI 狀態面板的近期任務點一筆，就會在這裡顯示紀錄', 'Click a recent task in the CLI Status panel to show its log here')}</Text>

    const 任務 = 紀錄.task
    let 狀態文字 = 中英('未完成', 'Not finished')
    if (任務.status === 'working') 狀態文字 = 中英('工作中', 'Working')
    else if (任務.status === 'done') {
      狀態文字 = 任務.durationMs === null ? 中英('完成', 'Done') : `${中英('完成 · 用時', 'Done · took')} ${用時文字(任務.durationMs)}`
    }
    const 看不到交辦內容 = 中英('（看不到交辦內容）', '(Prompt not available)')
    const 標頭 = (
      <Box key="record-head" flexDirection="column">
        <Text bold>{任務.title || 看不到交辦內容}</Text>
        <Text dimColor size="caption">
          {`${紀錄.tool === 'codex' ? 'Codex' : 'Antigravity'} · ${中英(`${月日時分(任務.startedAt)} 開始`, `started ${月日時分(任務.startedAt)}`)} · ${狀態文字}`}
        </Text>
      </Box>
    )

    // agy：對話內容存在它自己的資料庫、格式沒有公開，只給基本資料與接續查看的指令
    if (紀錄.tool === 'agy') {
      const 有編號 = /^[0-9a-f-]{36}$/.test(任務.id)
      return (
        <Box flexDirection="column" gap="md">
          {標頭}
          {有編號 && <Text size="caption">{`${中英('對話編號：', 'Conversation ID: ')}${任務.id}`}</Text>}
          <Text dimColor size="caption">
            {中英('Antigravity 的對話內容格式沒有公開，這裡只顯示基本資料。', "Antigravity's conversation format is not public, so only basic details are shown here.")}
            {有編號
              ? 中英(`要看完整內容，可在終端機執行 agy -r ${任務.id} 接續這個對話。`, ` To see everything, run agy -r ${任務.id} in a terminal to resume the conversation.`)
              : ''}
          </Text>
        </Box>
      )
    }

    // Codex：工作中打開的是當下的紀錄，要看最新進度就從近期任務再點一次
    return (
      <Box flexDirection="column" gap="md">
        {標頭}
        {紀錄.isLoading && <Text dimColor size="caption">{中英('讀取紀錄中…', 'Reading the log…')}</Text>}
        {紀錄.error !== null && <Text color="red">{紀錄.error}</Text>}
        {!紀錄.isLoading && 紀錄.error === null && (
          <Box key="record-body" flexDirection="column" gap="md">
            <Box key="record-prompt" flexDirection="column" gap="xs">
              <Text bold size="caption">{中英('交辦內容', 'Prompt')}</Text>
              <Text size="caption">{紀錄.prompt || 看不到交辦內容}</Text>
            </Box>
            <Box key="record-messages" flexDirection="column" gap="sm">
              <Text bold size="caption">{中英(`進度說明（${紀錄.messages.length} 則）`, `Progress messages (${紀錄.messages.length})`)}</Text>
              {紀錄.messages.length === 0 && <Text dimColor size="caption">{中英('Codex 還沒寫進度說明', 'Codex has not written any progress messages yet')}</Text>}
              {紀錄.messages.map((說明, 序) => (
                <Box key={`record-message-${序}`} flexDirection="column">
                  <Text dimColor size="caption">{時分(說明.at)}</Text>
                  <Text size="caption">{說明.text}</Text>
                </Box>
              ))}
            </Box>
            <Box key="record-files" flexDirection="column" gap="xs">
              <Text bold size="caption">{中英(`修改的檔案（${紀錄.files.length} 個）`, `Edited files (${紀錄.files.length})`)}</Text>
              {/* 只記得到 Codex 直接編輯的檔案；用指令（例如 PowerShell 的 Set-Content）寫入的不會出現在紀錄裡 */}
              {紀錄.files.length === 0 && (
                <Text dimColor size="caption">
                  {中英('沒有直接編輯的檔案（用指令寫入的檔案不會列在這裡）', 'No files edited directly (files written by commands are not listed)')}
                </Text>
              )}
              {紀錄.files.map((路徑, 序) => (
                <Text key={`record-file-${序}`} size="caption" wrap="truncate">{路徑}</Text>
              ))}
            </Box>
            <Text dimColor size="caption">{中英(`共執行 ${紀錄.commandCount} 個指令`, `${紀錄.commandCount} commands run`)}</Text>
            {任務.status === 'working' && (
              <Text dimColor size="caption">{中英('任務還在進行，要看最新進度請在近期任務再點一次', 'The task is still running; click it again in Recent tasks for the latest progress')}</Text>
            )}
          </Box>
        )}
      </Box>
    )
  })
}
