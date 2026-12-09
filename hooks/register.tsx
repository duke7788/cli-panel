import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { AgyQuota, AgySnapshot, CodexSnapshot, EnabledTools, ModelOption, QuotaWindow } from '../types'

const 面板 = 'cli-panel'
const 面板標題 = 'CLI 狀態'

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
  error: null,
}
// 欄位變動時換 shape 標籤，舊版存下的值會被當成初始值
const 快照 = atom({ plugin: 'cli-panel', key: 'snapshot' } as const, 初始快照, {
  shape: 'snapshot-5',
})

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
  defaultModel: '',
  error: null,
}
// 欄位變動時換 shape 標籤，舊版存下的值會被當成初始值
const agy快照 = atom({ plugin: 'cli-panel', key: 'agySnapshot' } as const, 初始agy快照, { shape: 'agy-7' })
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
  if (codex.isWorking) 說明.push('Codex 工作中')
  else 說明.push('Codex 閒置')
  if (五小時剩餘 !== null) 說明.push(`5 小時額度剩 ${五小時剩餘}%`)
  if (每週剩餘 !== null) 說明.push(`每週額度剩 ${每週剩餘}%`)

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
  const 說明 = [工作中 ? 'Antigravity 工作中' : 'Antigravity 閒置']
  if (五小時剩餘 !== null) 說明.push(`Gemini 5 小時額度剩 ${五小時剩餘}%`)
  if (每週剩餘 !== null) 說明.push(`Gemini 每週額度剩 ${每週剩餘}%`)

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

// 面板卡片標題旁、HUD 每一段前面的單一圖示
export function 單一圖示圖(資料: 圖示資料, 大小: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${大小} ${大小}" width="${大小}" height="${大小}">${淺色主題配色}${額度圖示(大小, 資料)}</svg>`
}


// Codex 的代號改成和 agy 標籤一樣的寫法：去掉 -、每個英文字首字大寫，gpt 寫成 GPT，xhigh 寫成 XHigh
// 例：gpt-6.2-sol → GPT 6.2 Sol，ultra → Ultra
export function Codex顯示名稱(代號: string): string {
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
export type 左側段落 = { 種類: 'GPT' | 'AGY'; 主文字: string; 副文字: string; 工作中: boolean; 開始時間?: number | null }

export function 左側段落們(codex: CodexSnapshot, agy: AgySnapshot): 左側段落[] {
  const 段落: 左側段落[] = []

  if (codex.isInstalled) {
    if (codex.isWorking) {
      段落.push({ 種類: 'GPT', 主文字: 'Codex 工作中', 副文字: '', 工作中: true, 開始時間: codex.startedAt })
    } else {
      // 快速模式開著時接在推理深度後面
      const 深度 = Codex顯示名稱(codex.effort)
      段落.push({ 種類: 'GPT', 主文字: Codex顯示名稱(codex.model), 副文字: codex.isFast ? `${深度} · 快速` : 深度, 工作中: false })
    }
  }

  if (agy.isInstalled) {
    if (agy.isWorking) {
      段落.push({ 種類: 'AGY', 主文字: 'Agy 工作中', 副文字: '', 工作中: true, 開始時間: agy.startedAt })
    } else {
      // 沒設定模型時用 agy 回報的實際模型
      const 目前 = 拆解agy模型(agy.model || agy.defaultModel)
      段落.push({ 種類: 'AGY', 主文字: 目前.模型, 副文字: 目前.深度, 工作中: false })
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
  if (值 !== null && !/^[\w.-]+$/.test(值)) throw new Error(`不接受的設定值：${值}`)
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
}

export function 解析紀錄尾段(尾段: string): 紀錄摘要 {
  const 摘要: 紀錄摘要 = { 開始時間: null, 結束時間: null, 最後時間: null }

  // 最後一筆的時間：Codex 寫檔時不會更新檔案修改時間（一直停在建檔時間），改用紀錄裡的時間判斷多久沒動靜
  const 時間位置 = 尾段.lastIndexOf('"timestamp":"')
  if (時間位置 >= 0) {
    const 起 = 時間位置 + 13
    const 最後時間 = Date.parse(尾段.slice(起, 尾段.indexOf('"', 起)))
    if (!Number.isNaN(最後時間)) 摘要.最後時間 = 最後時間
  }

  const 各行 = 尾段.split('\n')

  for (const 行 of 各行) {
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
  // 讀到查詢的回應就關掉輸入，app-server 會自己結束
  `while ($null -ne ($line = $p.StandardOutput.ReadLine())) { if ($line.StartsWith('{"id":2,')) { $line; break } }`,
  '$p.StandardInput.Close()',
  '',
].join('\r\n')

// 把 account/rateLimits/read 的回應換成額度視窗；primary 與 secondary 都收：Plus 是 5 小時＋每週，Pro 只有每週
export function 解析Codex額度回應(輸出: string): QuotaWindow[] {
  const 回應行 = 輸出.split(/\r?\n/).find(行 => 行.startsWith('{"id":2,'))
  if (!回應行) throw new Error('codex app-server 沒有回傳額度')
  const 回應 = JSON.parse(回應行)
  if (回應.error) throw new Error(`Codex 額度查詢失敗：${回應.error.message ?? JSON.stringify(回應.error)}`)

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
        讀取錯誤 = `讀不到 config.toml：${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}`
      }
      try {
        模型清單 = await 讀取模型清單($, 資料夾)
      } catch (錯誤) {
        讀取錯誤 = `讀不到模型清單：${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}`
      }
    }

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

    let 工作中 = false
    let 開始時間: number | null = null
    let 最近活動: number | null = null
    const 尾段長度 = 262144
    // 看最新的 20 個：工作中的紀錄檔修改時間停在建檔時間，只看 5 個時，長任務會被後來開的新對話擠出去
    // 大小沒變的檔案沿用上次結果不重讀，多看幾個幾乎不多花時間
    const 這次看的檔案 = 候選檔案.slice(0, 20)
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
      const 最後活動 = 摘要.最後時間 ?? 檔.修改時間
      // 下過指令的對話才算「上次工作」（和 agy 相同）；只開著 Codex 沒下指令的不算
      const 有任務 = 摘要.開始時間 !== null || 摘要.結束時間 !== null
      if (有任務 && (最近活動 === null || 最後活動 > 最近活動)) 最近活動 = 最後活動
      // 30 分鐘沒有新紀錄就不算工作中，避免 Codex 異常中斷、沒寫結束標記時一直顯示工作中
      if (現在 - 最後活動 > 30 * 60 * 1000) continue

      // 有開始、沒有更晚的結束 → 還在工作（長時間思考時紀錄可能好幾分鐘不動）；只開著 Codex 還沒下指令時沒有開始標記，不算工作
      const 進行中 =
        摘要.開始時間 !== null && (摘要.結束時間 === null || 摘要.開始時間 > 摘要.結束時間)
      if (進行中) {
        工作中 = true
        if (摘要.開始時間 !== null && (開始時間 === null || 摘要.開始時間 > 開始時間)) 開始時間 = 摘要.開始時間
      }
    }

    // 快取只留這次看得到的檔案，舊檔案的結果丟掉，避免越積越多
    for (const 路徑 of 紀錄快取.keys()) {
      if (!這次看的檔案.some(檔 => 檔.路徑 === 路徑)) 紀錄快取.delete(路徑)
    }

    // 額度：直接向官方查（約 2 秒）；查不到就沿用上次的，跳提示但不影響其他狀態
    let 查到額度: QuotaWindow[] | null = null
    if (查額度) {
      try {
        const 結果 = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', '-'], {
          stdin: Codex額度查詢腳本,
          timeoutMs: 20000,
        })
        查到額度 = 解析Codex額度回應(結果.stdout)
      } catch (錯誤) {
        await $.ui.toast(`Codex 額度沒有更新：${錯誤 instanceof Error ? 錯誤.message : String(錯誤)}`)
      }
    }

    // 先算出新狀態，和目前的比對，內容變了才寫入
    const 舊 = await read($, 快照)
    const 新: CodexSnapshot = {
      isInstalled: true,
      isWorking: 工作中,
      startedAt: 工作中 ? 開始時間 : null,
      // 只取到分鐘，工作中紀錄一直寫入時才不會每秒變
      lastWorkAt: 最近活動 !== null ? Math.floor(最近活動 / 60000) * 60000 : 舊.lastWorkAt,
      quotas: 套用重置(查到額度 ?? 舊.quotas, 現在, 視窗 => ({ ...視窗, usedPercent: 0, resetsAt: null })),
      quotaUpdatedAt: 查到額度 ? 現在 : 舊.quotaUpdatedAt,
      model: 設定 ? 設定.模型 : 舊.model,
      effort: 設定 ? 設定.推理深度 : 舊.effort,
      isFast: 設定 ? 設定.快速模式 : 舊.isFast,
      models: 模型清單 ?? 舊.models,
      // 錯誤只在完整重讀時更新；平常只看紀錄檔的檢查不清掉它，訊息才看得到
      error: 完整 ? 讀取錯誤 : 舊.error,
    }
    if (JSON.stringify(新) !== JSON.stringify(舊)) await update($, 快照, () => 新)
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

    await $.ui.toast('Codex 設定已更新，新對話開始套用')
  } catch (錯誤) {
    const 訊息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
    await $.ui.toast(`Codex 設定沒有寫入：${訊息}`)
  }
  // 重讀設定檔，狀態列與選單才會換成新值；不查額度
  await 輪詢($, true, false)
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
    if (結果.exitCode !== 0) throw new Error(結果.stderr.trim() || `agy usage 結束代碼 ${結果.exitCode}`)
    const 額度 = 解析agy額度(結果.stdout)
    if (!額度.length) throw new Error('看不懂 agy usage 的輸出')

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
    if (結果.exitCode !== 0) throw new Error(結果.stderr.trim() || `agy models 結束代碼 ${結果.exitCode}`)
    const 清單: string[] = []
    for (const 行 of 結果.stdout.split(/\r?\n/)) {
      const 標籤 = (行.split('\t')[1] ?? '').trim()
      if (標籤) 清單.push(標籤)
    }
    if (!清單.length) throw new Error('看不懂 agy models 的輸出')
    await update($, agy快照, 舊 => (JSON.stringify(舊.models) === JSON.stringify(清單) ? 舊 : { ...舊, models: 清單 }))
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

// Orchestrator 的決策、執行模型可選哪些，依官方模型說明頁（antigravity.google/docs/models/）；預設各是第一個
const 協調角色 = {
  planner: { 名稱: '決策', 可選: ['Gemini 4 Neon', 'Gemini 4 Carbon', 'Claude Opus 5.5'] },
  executor: { 名稱: '執行', 可選: ['Gemini 4 Hydrogen', 'Gemini 4 Neon', 'Claude Sonnet 5.5'] },
} as const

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
    const 項目 = 鍵 === 'model' ? '預設模型' : `${協調角色[鍵].名稱}模型`
    await $.ui.toast(`Antigravity ${項目}已更新，下次執行就會套用`)
  } catch (錯誤) {
    const 訊息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
    await $.ui.toast(`Antigravity 設定沒有寫入：${訊息}`)
  }
}

// ===== agy 工作狀態：讀 agy 每次執行留下的紀錄檔 =====
// 每次執行 agy 都會在 log 資料夾留一個 cli-日期_時間.log：有「Print mode: starting」而且送出訊息（sending message）才是 agy -p 任務
// （agy usage 沒有 Print mode；agy -p "/model" 這類斜線指令不送出訊息，都不算），
// 結束時會寫「Language server shutting down」。背景執行、終端機或其他對話裡跑的 agy -p 都看得到

export type agy紀錄摘要 = { 是任務: boolean; 已結束: boolean; 經過毫秒: number }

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
  for (const 行 of 內容.split('\n')) {
    const 時刻 = 行內時刻(行)
    if (時刻 !== null) 最後時刻 = 時刻
    // 多執行緒同時寫入時行可能黏在一起，取不到時刻就用前一行的
    if (開始時刻 === null && 行.includes('Print mode: starting')) 開始時刻 = 時刻 ?? 最後時刻
    if (開始時刻 !== null && 行.includes('sending message')) 是任務 = true
    if (行.includes('Language server shutting down')) 已結束 = true
  }

  let 經過毫秒 = 開始時刻 !== null && 最後時刻 !== null ? 最後時刻 - 開始時刻 : 0
  // 跨過午夜
  if (經過毫秒 < 0) 經過毫秒 += 24 * 60 * 60 * 1000
  return { 是任務, 已結束, 經過毫秒 }
}

// 每個紀錄檔上次讀到的大小、修改時間與解析結果；大小與修改時間都沒變就不重讀
const agy紀錄快取 = new Map<string, { 大小: number; 修改時間: number; 摘要: agy紀錄摘要 }>()

async function 檢查agy工作($: EngineInterface): Promise<void> {
  // 側邊面板關掉 Agy 時不讀
  if (!(await read($, 啟用)).agy) return
  try {
    const 資料夾 = (await 取得agy設定路徑($)).replace(/settings\.json$/, 'log')
    if (!(await $.fs.exists(資料夾))) return
    const 現在 = await $.clock.now()

    let 工作中 = false
    let 最新開始: number | null = null
    let 最近任務: number | null = null
    const 這次看的檔案: string[] = []
    for (const 項 of await $.fs.list(資料夾)) {
      if (項.kind !== 'file' || !項.name.startsWith('cli-') || !項.name.endsWith('.log')) continue
      // 30 分鐘沒寫入的不看：已經結束，或 agy 異常中斷沒寫結束訊息
      if (現在 - 項.mtimeMs > 30 * 60 * 1000) continue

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
      if (!摘要.是任務) continue

      if (最近任務 === null || 項.mtimeMs > 最近任務) 最近任務 = 項.mtimeMs
      if (摘要.已結束) continue
      工作中 = true
      // agy 的修改時間會跟著寫入更新，約等於最後一行的時間，往回推就是開始時間
      // 同時有好幾個任務時，顯示最新開始的那個（和 Codex 相同）
      const 開始 = 項.mtimeMs - 摘要.經過毫秒
      if (最新開始 === null || 開始 > 最新開始) 最新開始 = 開始
    }

    // 快取只留這次看得到的檔案
    for (const 路徑 of agy紀錄快取.keys()) {
      if (!這次看的檔案.includes(路徑)) agy紀錄快取.delete(路徑)
    }

    // 先算出新狀態，和目前的比對，內容變了才寫入（工作中每秒都會跑，寫入會讓畫面重畫、按鈕閃動）
    const 舊 = await read($, agy快照)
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
    }
    if (JSON.stringify(新) !== JSON.stringify(舊)) await update($, agy快照, () => 新)
    // 任務剛結束：重讀額度
    if (舊.isWorking && !工作中) void 讀取agy狀態($)
  } catch {
    // 紀錄檔讀不到不影響其他功能，下次再試
  }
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

// 側邊面板切換開關：存到 $.store 讓下次對話沿用；重新打開時馬上讀一次，不用等定時檢查
async function 切換使用($: EngineInterface, 哪家: 'codex' | 'agy', 開: boolean): Promise<void> {
  const 新 = { ...(await read($, 啟用)), [哪家]: 開 }
  await update($, 啟用, () => 新)
  try {
    await $.store.set(開關存放鍵, 新)
  } catch {
    await $.ui.toast('開關已套用，但沒有存下來，下次對話會回到預設')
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
    await Promise.all([輪詢($, true), 檢查agy工作($), 讀取agy狀態($), 讀取agy模型清單($)])
  } finally {
    重讀中 = false
    await update($, 更新中, () => false)
  }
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

// 額度長條的名稱：5 小時、每週
function 週期名稱(分鐘: number | null): string {
  if (分鐘 === null) return '額度'
  if (分鐘 === 10080) return '每週'
  if (分鐘 % 1440 === 0) return `${分鐘 / 1440} 天`
  if (分鐘 % 60 === 0) return `${分鐘 / 60} 小時`
  return `${分鐘} 分鐘`
}

// ===== 註冊 =====

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'cli-panel',
      description: '顯示 Codex 與 Antigravity 狀態列',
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
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const 開關 = await read($, 啟用)
    if ((開關.codex && 是Codex指令(e.command)) || (開關.agy && 是agy指令(e.command))) await 切換橫列($, true)
    return next(e)
  })
  on('tool.call', { tool: 'PowerShell' }, async ($, e, next) => {
    const 開關 = await read($, 啟用)
    if ((開關.codex && 是Codex指令(e.command)) || (開關.agy && 是agy指令(e.command))) await 切換橫列($, true)
    return next(e)
  })

  on('command.run', { command: 'cli-panel' }, async $ => {
    await 切換橫列($, true)
    return { text: 'Codex 與 Antigravity 狀態列已顯示在輸入框上方。' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // 沒叫出來、或問卷佔用橫列時都不畫
    if (e.props.hasSurvey || !(await read($, 顯示橫列))) return next(e)

    const 元件 = $.ui.resolve(e)
    const { Box, Text, Button } = 元件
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
    const 空白提示 = !開關.codex && !開關.agy ? 'Codex 與 Agy 都已在側邊面板關閉' : '沒有偵測到 Codex 或 Agy'

    return (
      <Box flexDirection="row" alignItems="center" gap={1} width="100%">
        {/* 左邊多留 xs 的內距（使用者看過不加、加 2px、加 xs 三種，選了 xs）；
            撐滿剩下的空間，放不下時截短最後一段的文字，不擠到按鈕 */}
        <Box flexDirection="row" alignItems="center" gap="sm" flexGrow={1} flexShrink={1} minWidth={0} paddingLeft="xs">
          {段落們.length === 0 && <Text dimColor size="footnote">{空白提示}</Text>}
          {段落們.map((段, 序) => (
            <Box key={`hud-${序}`} flexDirection="row" alignItems="center" gap="sm" flexShrink={序 === 段落們.length - 1 ? 1 : 0} minWidth={0}>
              {序 > 0 && <Text dimColor size="footnote">{'  |  '}</Text>}
              {'Svg' in 元件 && (
                // 寬高都要指定，只給寬度時高度會沿用圖檔原本的尺寸
                // 不加 isInteractive：那會改用內嵌框架畫，畫面重畫時框架重新載入，滑鼠移到按鈕上會閃動；一般圖片也能跑呼吸動畫
                <元件.Svg
                  source={單一圖示圖(段.種類 === 'GPT' ? GPT圖示資料(狀態) : AGY圖示資料(agy), 圖示大小)}
                  alt={(段.種類 === 'GPT' ? GPT圖示資料(狀態) : AGY圖示資料(agy)).說明.join('，')}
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
                  {段.主文字}
                  {段.副文字 ? <Text dimColor>{` ${段.副文字}`}</Text> : ''}
                </Text>
              )}
            </Box>
          ))}
        </Box>
        {!('Svg' in 元件) && 段落們.length > 0 && <Text dimColor>{額度說明.join('，')}</Text>}
        {/* 按鈕沒有圖示屬性：用齒輪與 ✕ 字元當圖示（齒輪加文字樣式選擇符，避免變成彩色 emoji），齒輪字級放大才和 ✕ 平衡。
            不用 role="dismiss"：桌面版會把整列改成提示樣式，按鈕被擠到右上角，無法上下置中 */}
        {/* 三個按鈕包在同一個無間距的 Box，讓重新整理、齒輪與 ✕ 靠在一起（使用者選的 H1 設計） */}
        <Box flexDirection="row" alignItems="center" gap={0}>
          <Button key="cli-refresh" label="重新整理" plain dimColor onPress={() => void 全部重讀($)}>
            <Text>↻</Text>
          </Button>
          <Button key="cli-settings" label="打開 CLI 狀態面板" plain dimColor onPress={() => void $.ui.open({ id: 面板, title: 面板標題 })}>
            <Text size="heading">{'⚙︎'}</Text>
          </Button>
          <Button key="cli-hide" label="關閉 CLI 狀態列" plain dimColor onPress={() => 切換橫列($, false)}>
            <Text>✕</Text>
          </Button>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: 面板 }, async ($, e) => {
    const 元件 = $.ui.resolve(e)
    const { Box, Text, Select, Progress, Button } = 元件
    const 狀態 = await read($, 快照)
    const agy = await read($, agy快照)
    const 開關 = await read($, 啟用)
    const 正在更新 = await read($, 更新中)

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
        {'Svg' in 元件 && <元件.Svg source={單一圖示圖(資料, 44)} alt={資料.說明.join('，')} width={44} height={44} />}
        <Box flexDirection="column">
          <Text bold>{名稱}</Text>
          {開始時間 !== null && 'Client' in 元件 ? (
            <元件.Client
              key={`${名稱}-time`}
              module="./elapsed.tsx"
              props={{ 前綴: '工作中 · 已執行', 開始時間, 字級: 'caption', 暗色: true }}
            />
          ) : (
            <Text dimColor size="caption">{狀態文字}</Text>
          )}
        </Box>
      </Box>
    )

    // 兩家統一寫法：工作中顯示已執行幾分幾秒（沒有 Client 的介面只寫「工作中」），閒置顯示上次工作時間
    const Codex開始時間 = 狀態.isWorking ? 狀態.startedAt : null
    const 狀態說明 = 狀態.isWorking
      ? '工作中'
      : 狀態.lastWorkAt === null
        ? '閒置'
        : `閒置 · 上次工作 ${月日時分(狀態.lastWorkAt)}`

    const agy開始時間 = agy.isWorking ? agy.startedAt : null
    const agy狀態說明 =
      agy.isWorking
        ? '工作中'
        : agy.lastWorkAt === null
          ? '閒置'
          : `閒置 · 上次工作 ${月日時分(agy.lastWorkAt)}`

    // 開著又有安裝的才畫完整卡片；關掉的那一家只畫一張帶開關的小卡片，方便再打開
    const 顯示Codex = 開關.codex && 狀態.isInstalled
    const 顯示agy = 開關.agy && agy.isInstalled
    const 都沒安裝 = 開關.codex && 開關.agy && !狀態.isInstalled && !agy.isInstalled

    // 縮小成小視窗時只看圖示與狀態
    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column" gap="sm">
          {!顯示Codex && !顯示agy && <Text dimColor>{都沒安裝 ? '沒有偵測到 Codex 或 Antigravity' : '沒有開啟的工具'}</Text>}
          {顯示Codex && 卡片標題('Codex', GPT圖示資料(狀態), 狀態說明, Codex開始時間)}
          {顯示agy && 卡片標題('Antigravity', AGY圖示資料(agy), agy狀態說明, agy開始時間)}
        </Box>
      )
    }

    // 使用開關：關掉後不檢查、不讀檔、不跑程式，HUD 也不顯示
    const 開關選單 = (哪家: 'codex' | 'agy') => (
      <Select
        key={`${哪家}-enabled`}
        label="使用"
        options={[
          { value: 'on', label: '開' },
          { value: 'off', label: '關（不檢查、不顯示，最省資源）' },
        ]}
        value={開關[哪家] ? 'on' : 'off'}
        onSelect={值 => {
          const 開 = 值 === 'on'
          if (開 !== 開關[哪家]) void 切換使用($, 哪家, 開)
        }}
      />
    )

    const 關閉卡片 = (名稱: string, 哪家: 'codex' | 'agy') => (
      <Box key={`${哪家}-off-card`} flexDirection="column" gap="sm" borderStyle="round" padding="md">
        <Box flexDirection="column">
          <Text bold>{名稱}</Text>
          <Text dimColor size="caption">已關閉 · 不檢查也不顯示在 HUD</Text>
        </Box>
        {開關選單(哪家)}
      </Box>
    )

    // ===== Codex 卡片 =====

    // 下拉選單選項：最前面放「Codex 預設」（選它會刪掉設定檔裡那一行，和 agy 的選單相同）
    // 目前值若不在清單中也要列出，避免選單顯示錯值
    const 模型選項 = [{ value: Codex預設, label: '（Codex 預設）' }]
    // 選單顯示和狀態列一樣的寫法（GPT 6.2 Sol、Ultra），寫入設定檔的值仍是原本的代號
    for (const 項 of 狀態.models) 模型選項.push({ value: 項.slug, label: Codex顯示名稱(項.slug) })
    if (!模型選項.some(項 => 項.value === 狀態.model)) 模型選項.push({ value: 狀態.model, label: Codex顯示名稱(狀態.model) })

    const 目前模型 = 狀態.models.find(項 => 項.slug === 狀態.model)
    const 可用等級 = 目前模型 ? 目前模型.efforts : ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']
    const 推理選項 = [{ value: Codex預設, label: '（Codex 預設）' }]
    for (const 等級 of 可用等級) 推理選項.push({ value: 等級, label: Codex顯示名稱(等級) })
    if (!推理選項.some(項 => 項.value === 狀態.effort)) 推理選項.push({ value: 狀態.effort, label: Codex顯示名稱(狀態.effort) })

    const Codex卡片 = (
      <Box key="codex-card" flexDirection="column" gap="sm" borderStyle="round" padding="md">
        {卡片標題('Codex', GPT圖示資料(狀態), 狀態說明, Codex開始時間)}
        {開關選單('codex')}

        {/* Plus 有 5 小時與每週兩條，Pro 只有每週一條；顏色和 HUD 圓環一致 */}
        {狀態.quotas.length === 0 ? (
          <Text dimColor size="caption">還沒有額度資料，按 ↻ 重新整理查詢</Text>
        ) : (
          狀態.quotas.map(視窗 => (
            <Box key={`quota-${視窗.windowMinutes ?? 'x'}`} flexDirection="column">
              <Progress
                label={週期名稱(視窗.windowMinutes)}
                value={剩餘百分比(視窗)}
                max={100}
                valueText={`剩 ${剩餘百分比(視窗)}%`}
                color={視窗.windowMinutes !== null && 視窗.windowMinutes < 1440 ? 五小時色 : 每週色}
              />
              {視窗.resetsAt !== null && <Text dimColor size="caption">{`重置於 ${月日時分(視窗.resetsAt)}`}</Text>}
            </Box>
          ))
        )}
        {/* 更新時間只寫一次，放在額度下方，和 agy 卡片相同 */}
        {狀態.quotaUpdatedAt !== null && <Text dimColor size="caption">額度更新於 {月日時分(狀態.quotaUpdatedAt)}</Text>}

        <Select
          key="model"
          label="模型"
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
          label="推理深度"
          options={推理選項}
          value={狀態.effort}
          onSelect={值 => {
            if (值 !== 狀態.effort) void 寫入設定($, [{ 鍵: 'model_reasoning_effort', 值: 值 === Codex預設 ? null : 值 }])
          }}
        />
        <Select
          key="fast"
          label="快速模式"
          options={[
            { value: 'on', label: '開（較快，較耗額度）' },
            { value: 'off', label: '關' },
          ]}
          value={狀態.isFast ? 'on' : 'off'}
          onSelect={值 => {
            const 開 = 值 === 'on'
            if (開 !== 狀態.isFast) void 寫入設定($, [{ 鍵: 'service_tier', 值: 開 ? 'priority' : null }])
          }}
        />
        <Text dimColor size="caption">變更寫入 ~/.codex/config.toml，Codex 開新對話才會套用</Text>
        {狀態.error !== null && <Text color="red">讀取失敗：{狀態.error}</Text>}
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
        其他額度[群組].push(`${週期} ${額度.remainingPercent}%`)
      }
    }

    // 模型選單：同一模型的各推理深度只列一次，最前面放「agy 預設」；目前值不在清單中也要列出
    // 沒設定模型時，用 agy 回報的實際模型決定推理深度選單與要不要顯示 Orchestrator 選單
    const agy目前 = 拆解agy模型(agy.model || agy.defaultModel)
    const agy模型值 = agy.model ? agy目前.模型 : ''
    const agy模型選項 = [{ value: '', label: agy.defaultModel ? `（Antigravity 預設：${agy.defaultModel}）` : '（Antigravity 預設）' }]
    for (const 標籤 of agy.models) {
      const 名稱 = 拆解agy模型(標籤).模型
      if (!agy模型選項.some(項 => 項.value === 名稱)) agy模型選項.push({ value: 名稱, label: 名稱 })
    }
    if (agy.model && !agy模型選項.some(項 => 項.value === agy目前.模型)) agy模型選項.push({ value: agy目前.模型, label: agy目前.模型 })

    // 推理深度選單：目前模型有的深度，由淺到深
    const agy深度選項: { value: string; label: string }[] = []
    for (const 深度 of agy推理深度) {
      if (agy.models.includes(`${agy目前.模型} (${深度})`)) agy深度選項.push({ value: 深度, label: 深度 })
    }

    // Orchestrator 的決策、執行各一組「模型＋推理深度」選單
    const 協調選單 = (角色: keyof typeof 協調角色) => {
      const 設定 = 協調角色[角色]
      const 預設模型 = 設定.可選[0]
      const 目前標籤 = agy[角色]
      const 目前 = 拆解agy模型(目前標籤)

      // 模型：官方列出可擔任這個角色、而且帳號用得到的模型
      const 模型選項 = [{ value: '', label: `（Antigravity 預設：${預設模型}）` }]
      for (const 名稱 of 設定.可選) {
        if (agy.models.some(標籤 => 拆解agy模型(標籤).模型 === 名稱)) 模型選項.push({ value: 名稱, label: 名稱 })
      }
      if (目前標籤 && !模型選項.some(項 => 項.value === 目前.模型)) 模型選項.push({ value: 目前.模型, label: 目前.模型 })

      // 推理深度：沒設定時列預設模型的深度，最前面放「agy 預設」（官方沒公開預設是哪一級）
      const 深度模型 = 目前標籤 ? 目前.模型 : 預設模型
      const 深度選項 = 目前標籤 ? [] : [{ value: '', label: '（Antigravity 預設）' }]
      for (const 深度 of agy推理深度) {
        if (agy.models.includes(`${深度模型} (${深度})`)) 深度選項.push({ value: 深度, label: 深度 })
      }

      return (
        <Box key={`agy-${角色}-row`} flexDirection="row" flexWrap="wrap" gap="sm">
          <Select
            key={`agy-${角色}`}
            label={設定.名稱}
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
              label="深度"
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

    const agy卡片 = (
      <Box key="agy-card" flexDirection="column" gap="sm" borderStyle="round" padding="md">
        {卡片標題('Antigravity', AGY圖示資料(agy), agy狀態說明, agy開始時間)}
        {開關選單('agy')}

        {Gemini額度.map(額度 => (
          <Box key={`agy-${額度.label}`} flexDirection="column">
            <Progress
              label={額度.label.replace(/^Gemini /, '')}
              value={額度.remainingPercent}
              max={100}
              valueText={`剩 ${額度.remainingPercent}%`}
              color={額度.label === 'Gemini 5 小時' ? 五小時色 : 每週色}
            />
            <Text dimColor size="caption">{額度.resetsAt === null ? '尚未使用' : `重置於 ${月日時分(額度.resetsAt)}`}</Text>
          </Box>
        ))}
        {Object.keys(其他額度).map(群組 => (
          <Text key={`agy-other-${群組}`} dimColor size="caption">
            {群組}：{(其他額度[群組] ?? []).join('・')}
          </Text>
        ))}
        {agy.quotaUpdatedAt !== null && <Text dimColor size="caption">額度更新於 {月日時分(agy.quotaUpdatedAt)}</Text>}

        <Select
          key="agy-model"
          label="模型"
          options={agy模型選項}
          value={agy模型值}
          onSelect={值 => {
            if (值 === agy模型值) return
            // 只接受清單裡的模型；選「agy 預設」就刪掉 model 鍵
            const 標籤 = 值 ? 挑選agy標籤(agy.models, 值, agy目前.深度) : ''
            if (值 && !標籤) return
            void 寫入agy設定($, 'model', 標籤)
          }}
        />
        {agy深度選項.length > 0 && (
          <Select
            key="agy-effort"
            label="推理深度"
            options={agy深度選項}
            value={agy目前.深度}
            onSelect={值 => {
              const 標籤 = `${agy目前.模型} (${值})`
              if (值 !== agy目前.深度 && agy.models.includes(標籤)) void 寫入agy設定($, 'model', 標籤)
            }}
          />
        )}
        {agy目前.模型.startsWith('Orchestrator') && (
          <Box key="agy-orchestrator" flexDirection="column" gap="sm" paddingLeft="md">
            <Text dimColor size="caption">Orchestrator：決策模型負責規劃，執行模型負責動手</Text>
            {協調選單('planner')}
            {協調選單('executor')}
          </Box>
        )}
        <Text dimColor size="caption">變更寫入 ~/.gemini/antigravity-cli/settings.json，Antigravity 下次執行就會套用</Text>
        {agy.error !== null && <Text color="red">讀取失敗：{agy.error}</Text>}
      </Box>
    )

    // 開著的只顯示有安裝的那幾家，每家一張圓角卡片；關掉的顯示帶開關的小卡片
    return (
      <Box flexDirection="column" gap="md">
        {/* 最上方一列：右邊是重新整理按鈕（使用者選的 P1 設計）；左邊只在重讀期間顯示「更新中…」，更新時間寫在各卡片的額度下方 */}
        <Box flexDirection="row" alignItems="center" justifyContent="space-between">
          <Text dimColor size="caption">{正在更新 ? '更新中…' : ''}</Text>
          <Button key="pane-refresh" label="重新整理" plain dimColor onPress={() => void 全部重讀($)}>
            <Text size="caption">↻ 重新整理</Text>
          </Button>
        </Box>
        {都沒安裝 && <Text dimColor>沒有偵測到 Codex 或 Antigravity。安裝後開新對話就會出現。</Text>}
        {開關.codex ? 顯示Codex && Codex卡片 : 關閉卡片('Codex', 'codex')}
        {開關.agy ? 顯示agy && agy卡片 : 關閉卡片('Antigravity', 'agy')}
      </Box>
    )
  })
}
