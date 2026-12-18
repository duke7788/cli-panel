import { expect, test } from 'claude-code/testing'

import type { AgySnapshot, CodexSnapshot } from '../types'
import { 經過時間文字 } from './elapsed'
import { Codex顯示名稱, 左側段落們, 拆解agy模型, 挑選agy標籤, 解析協調模型, 改寫頂層設定, 有新版, 解析agy紀錄, 解析agy對話標題, 解析agy額度, 找出交辦內容, 解析Codex額度回應, 解析紀錄尾段, 讀取頂層設定, 有Codex行程, 有agy行程, 是Codex未登入, AGY圖示資料, GPT圖示資料, 單一圖示圖 } from './register'

const 設定 = [
  'model = "gpt-6.2-sol"',
  'model_reasoning_effort = "ultra"',
  'service_tier = "priority"',
  '',
  '[profiles.fast]',
  'model = "gpt-6-luna"',
  '',
].join('\r\n')

test('只改頂層設定，不動 [區段] 裡的同名鍵，保留 CRLF', async () => {
  const 改後 = 改寫頂層設定(設定, 'model', 'gpt-6.2-astra')
  expect(讀取頂層設定(改後, 'model')).toBe('gpt-6.2-astra')
  expect(改後.includes('[profiles.fast]\r\nmodel = "gpt-6-luna"')).toBe(true)
})

test('關閉快速模式會刪掉該行，再打開會補回', async () => {
  const 關 = 改寫頂層設定(設定, 'service_tier', null)
  expect(讀取頂層設定(關, 'service_tier')).toBe(null)
  expect(關.includes('service_tier')).toBe(false)
  const 開 = 改寫頂層設定(關, 'service_tier', 'priority')
  expect(讀取頂層設定(開, 'service_tier')).toBe('priority')
})

test('拒絕可能破壞 TOML 的值', async () => {
  expect(() => 改寫頂層設定(設定, 'model', 'x"\nevil = "1')).toThrow()
})

test('從紀錄尾段判斷工作中', async () => {
  const 尾段 = [
    'cut-off half line"}',
    '{"timestamp":"2026-12-07T08:00:00.000Z","type":"event_msg","payload":{"type":"task_started"}}',
    '{"timestamp":"2026-12-07T08:00:05.000Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":33.0,"window_minutes":10080,"resets_at":1796891397}}}}',
  ].join('\n')
  const 工作 = 解析紀錄尾段(尾段)
  expect(工作.開始時間).toBe(Date.parse('2026-12-07T08:00:00.000Z'))
  expect(工作.結束時間).toBe(null)
  // token_count 帶的額度與寫入時間
  expect(工作.額度).toEqual({
    視窗: [{ usedPercent: 33, windowMinutes: 10080, resetsAt: 1796891397000 }],
    更新於: Date.parse('2026-12-07T08:00:05.000Z'),
  })

  const 完成 = 解析紀錄尾段(
    尾段 + '\n{"timestamp":"2026-12-07T08:01:00.000Z","type":"event_msg","payload":{"type":"task_complete"}}',
  )
  expect((完成.結束時間 ?? 0) > (完成.開始時間 ?? 0)).toBe(true)

  // 最後一筆的時間，用來取代 Codex 不會更新的檔案修改時間
  expect(工作.最後時間).toBe(Date.parse('2026-12-07T08:00:05.000Z'))
  expect(完成.最後時間).toBe(Date.parse('2026-12-07T08:01:00.000Z'))
})

test('Codex 主程式還在不在：只認 codex.exe，常駐的 sandbox 服務與指令執行器不算', async () => {
  // 任務被中途停止後實際留下的行程清單（tasklist /FO CSV /NH）
  const 只剩常駐 = [
    '"System Idle Process","0","Services","0","8 K"',
    '"codex-windows-sandbox-service.exe","25960","Services","0","22,112 K"',
    '"codex-command-runner-0.174.0-alpha.17.exe","73180","Console","1","1,040 K"',
    '"node.exe","5120","Console","1","48,000 K"',
  ].join('\r\n')
  expect(有Codex行程(只剩常駐)).toBe(false)
  expect(有Codex行程(只剩常駐 + '\r\n"codex.exe","9001","Console","1","90,000 K"')).toBe(true)
  // 檔名大小寫不同也認得
  expect(有Codex行程('"Codex.exe","9001","Console","1","90,000 K"')).toBe(true)
  expect(有Codex行程('')).toBe(false)
})

test('agy 主程式還在不在：只認 agy.exe，其他名稱含 agy 的程式不算', async () => {
  const 沒有agy = ['"System Idle Process","0","Services","0","8 K"', '"agy-helper.exe","3100","Console","1","2,000 K"', '"node.exe","5120","Console","1","48,000 K"'].join('\r\n')
  expect(有agy行程(沒有agy)).toBe(false)
  expect(有agy行程(沒有agy + '\r\n"agy.exe","7001","Console","1","80,000 K"')).toBe(true)
  // 檔名大小寫不同也認得
  expect(有agy行程('"AGY.exe","7001","Console","1","80,000 K"')).toBe(true)
  expect(有agy行程('')).toBe(false)
})

test('agy 紀錄檔：Print mode 送出訊息才是任務，看得出結束與已跑多久，跨午夜也對', async () => {
  const 任務 = [
    'I1208 11:13:05.100000       1 server.go:3071] Starting language server process',
    'I1208 11:13:05.155758       1 printmode.go:209] Print mode: starting (promptLength=336)',
    'I1208 11:13:06.700017       1 session.go:204] Print mode: conversation=4900985b, sending message',
    'II1208 11:13:40.000000      9 黏在一起的行',
    'I1208 11:14:40.231177       1 manager.go:1034] CLI store manager shutting down',
  ].join('\n')
  // 11:13:05.155 到 11:14:40.231：精確到毫秒
  expect(解析agy紀錄(任務)).toEqual({ 是任務: true, 已結束: false, 經過毫秒: 95076, 對話編號: '4900985b', 回應次數: 0, 登入失敗: false })
  expect(解析agy紀錄(任務 + '\nI1208 11:14:40.236935    6737 server.go:5144] Language server shutting down').已結束).toBe(true)

  // agy usage 的紀錄沒有 Print mode，不算任務
  expect(解析agy紀錄('I1208 16:00:47.759299  32 server.go:3071] Starting\nI1208 16:00:50.884756  410 server.go:5292] Language server shutting down').是任務).toBe(false)

  // agy -p "/model" 這類斜線指令有 Print mode: starting 但不送出訊息，也不算任務（mod 自己問預設模型時才不會顯示成工作中）
  const 斜線指令 = 'I1209 12:30:19.761833  1 printmode.go:209] Print mode: starting (promptLength=6)\nI1209 12:30:22.420540  1 printmode.go:349] Print mode: running slash command /model'
  expect(解析agy紀錄(斜線指令).是任務).toBe(false)

  // 實測偶爾在送出訊息前就寫一次 shutting down（原因不明），不能當成結束
  const 送出前關閉 = [
    'I1218 15:37:39.384203       1 printmode.go:221] Print mode: starting (promptLength=3656, model="", conversationID="")',
    'I1218 15:37:39.393327       1 printmode.go:430] Print mode: not authenticated, trying silent auth',
    'I1218 15:37:41.423045    1318 server.go:6560] Language server shutting down',
    'I1218 15:37:41.413492       1 session.go:221] Print mode: conversation=a0059a44-7a0e-4f2c-a983-24c67a919ce0, sending message',
    'I1218 15:37:45.000000     306 http_helpers.go:844] URL: https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse',
    'I1218 15:38:10.000000     306 http_helpers.go:844] URL: https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse',
  ].join('\n')
  expect(解析agy紀錄(送出前關閉)).toEqual({ 是任務: true, 已結束: false, 經過毫秒: 30616, 對話編號: 'a0059a44-7a0e-4f2c-a983-24c67a919ce0', 回應次數: 2, 登入失敗: false })
  expect(解析agy紀錄(送出前關閉 + '\nI1218 15:44:28.991462    5786 server.go:6560] Language server shutting down').已結束).toBe(true)

  const 跨午夜 = 'I1208 23:59:00.000000  1 printmode.go:209] Print mode: starting\nI1209 00:01:30.000000  9 server.go:1] x'
  expect(解析agy紀錄(跨午夜).經過毫秒).toBe(150000)

  // 每次 -p 開頭的 not authenticated 接著就登入成功，是正常流程，不算登入失敗（上面的送出前關閉樣本也有這行）
  expect(解析agy紀錄(送出前關閉).登入失敗).toBe(false)
  // 沒登入又沒有終端機可以互動登入：沒送出訊息，不算任務，但看得出登入失敗
  const 沒登入 = [
    'I1218 16:00:00.000000       1 printmode.go:221] Print mode: starting (promptLength=20, model="", conversationID="")',
    'I1218 16:00:00.010000       1 printmode.go:430] Print mode: not authenticated, trying silent auth',
    'I1218 16:00:00.020000       1 printmode.go:440] Print mode: silent auth failed',
    'E1218 16:00:00.030000       1 printmode.go:450] Print mode: not logged in and no controlling terminal; cannot complete interactive login',
  ].join('\n')
  expect(解析agy紀錄(沒登入)).toMatchObject({ 是任務: false, 登入失敗: true })
})

test('Codex 額度查詢回應：Plus 的 5 小時與每週都讀出來，短週期排前面；錯誤回應要報錯', async () => {
  // 不依賴 primary／secondary 哪個是哪個，故意把每週放在 primary；前面混著其他通知行
  const 輸出 = [
    '{"id":1,"result":{}}',
    '{"method":"remoteControl/status/changed","params":{}}',
    '{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":12,"windowDurationMins":10080,"resetsAt":1796891397},"secondary":{"usedPercent":41.6,"windowDurationMins":300,"resetsAt":1796600000}}}}',
  ].join('\r\n')
  const 視窗 = 解析Codex額度回應(輸出)
  expect(視窗).toEqual([
    { usedPercent: 41.6, windowMinutes: 300, resetsAt: 1796600000000 },
    { usedPercent: 12, windowMinutes: 10080, resetsAt: 1796891397000 },
  ])

  expect(() => 解析Codex額度回應('{"id":2,"error":{"message":"not logged in"}}')).toThrow('not logged in')
  expect(() => 解析Codex額度回應('')).toThrow('沒有回傳額度')

  // 沒登入時 app-server 的錯誤回應把 id 寫在最後（codex-cli 0.179.0 實測），要認得出來，不能等到逾時
  const 沒登入 = '{"id":1,"result":{}}\r\n{"error":{"code":-32600,"message":"codex account authentication required to read rate limits"},"id":2}'
  let 錯誤訊息 = ''
  try {
    解析Codex額度回應(沒登入)
  } catch (錯誤) {
    錯誤訊息 = 錯誤 instanceof Error ? 錯誤.message : String(錯誤)
  }
  expect(是Codex未登入(錯誤訊息)).toBe(true)
  // codex exec 沒登入時的輸出；一般錯誤或回覆裡提到 login 不算
  expect(是Codex未登入('Reading additional input from stdin. Close stdin to start the turn.\nError: Not logged in. Run `codex login` or set CODEX_API_KEY.')).toBe(true)
  expect(是Codex未登入('Codex 額度查詢失敗：rate limited')).toBe(false)
  expect(是Codex未登入('已完成，請記得執行 codex login 前先確認帳號')).toBe(false)
})

test('解析 agy usage：中文標籤、1970 的重置時間當成尚未使用、略過看不懂的列', async () => {
  const 輸出 = [
    'Gemini Models\tWeekly Limit Remaining\t80%\t2026-12-15T01:32:26Z',
    'Claude and GPT models\tFive Hour Limit Remaining\t100%\t1970-01-01T00:00:00Z',
    'Some warning line',
    '',
  ].join('\r\n')
  expect(解析agy額度(輸出)).toEqual([
    { label: 'Gemini 每週', remainingPercent: 80, resetsAt: Date.parse('2026-12-15T01:32:26Z') },
    { label: 'Claude／GPT 5 小時', remainingPercent: 100, resetsAt: null },
  ])
})

const Codex基本: CodexSnapshot = {
  isInstalled: true,
  isWorking: false,
  startedAt: null,
  lastWorkAt: null,
  quotas: [],
  quotaUpdatedAt: null,
  model: 'gpt-6.2-sol',
  effort: 'max',
  isFast: false,
  models: [],
  recentTasks: [],
  version: '',
  latestVersion: '',
  signedOut: false,
  error: null,
}
const agy基本: AgySnapshot = {
  isInstalled: true,
  isWorking: false,
  startedAt: null,
  lastWorkAt: null,
  quotas: [
    { label: 'Gemini 5 小時', remainingPercent: 100, resetsAt: null },
    { label: 'Gemini 每週', remainingPercent: 80, resetsAt: null },
    { label: 'Claude／GPT 每週', remainingPercent: 5, resetsAt: null },
  ],
  quotaUpdatedAt: null,
  models: [],
  model: '',
  planner: '',
  executor: '',
  defaultModel: '',
  recentTasks: [],
  version: '',
  signedOut: false,
  error: null,
}
const 五小時黃 = 'stroke="#EF9F27"'
const 每週綠 = 'stroke="#5DCAA5"'

test('HUD：GPT Plus 上半 5 小時黃、下半每週綠，從左側起點；AGY 只看 Gemini', async () => {
  const GPT = GPT圖示資料({
    ...Codex基本,
    quotas: [
      { usedPercent: 60, windowMinutes: 300, resetsAt: null },
      { usedPercent: 33, windowMinutes: 10080, resetsAt: null },
    ],
  })
  expect(GPT.說明.join('，')).toBe('Codex 閒置，5 小時額度剩 40%，每週額度剩 67%')
  expect(AGY圖示資料(agy基本).說明.join('，')).toBe('Antigravity 閒置，Gemini 5 小時額度剩 100%，Gemini 每週額度剩 80%')
  const 圖 = 單一圖示圖(GPT, 28)
  expect(圖).toContain('width="28" height="28"')
  // 上下半圈都從左側 (4,30) 起點；上半順時針（sweep 1）、下半逆時針（sweep 0）
  expect(圖).toContain(`d="M4 30 A26 26 0 0 1 56 30" fill="none" ${五小時黃} stroke-width="6" pathLength="100" stroke-dasharray="40 100"`)
  expect(圖).toContain(`d="M4 30 A26 26 0 0 0 56 30" fill="none" ${每週綠} stroke-width="6" pathLength="100" stroke-dasharray="67 100"`)
  // 剩很少也不變色：沒有紅色
  expect(圖.includes('#E24B4A')).toBe(false)
  // 閒置時沒有呼吸動畫，LOGO 是灰色
  expect(圖.includes('<animate')).toBe(false)
  expect(圖).toContain('stroke="#888780"')
})

test('HUD：GPT Pro 只有每週額度，整圈綠色、從 12 點逆時針；工作中 LOGO 呼吸', async () => {
  const GPT = GPT圖示資料({ ...Codex基本, isWorking: true, startedAt: 1000, quotas: [{ usedPercent: 28, windowMinutes: 10080, resetsAt: null }] })
  const AGY = AGY圖示資料({ ...agy基本, isWorking: true })
  // 說明不放經過時間，避免每秒改變圖示屬性讓 LOGO 閃爍
  expect(GPT.說明.join('，')).toBe('Codex 工作中，每週額度剩 72%')
  expect(AGY.說明.join('，')).toBe('Antigravity 工作中，Gemini 5 小時額度剩 100%，Gemini 每週額度剩 80%')
  expect(單一圖示圖(GPT, 28)).toContain(`<circle cx="30" cy="30" r="26" fill="none" ${每週綠} stroke-width="6" pathLength="100" stroke-dasharray="72 100" transform="translate(60 0) scale(-1 1) rotate(-90 30 30)"/>`)
  // 工作中：各有一個呼吸動畫，LOGO 變亮
  for (const 圖 of [單一圖示圖(GPT, 28), 單一圖示圖(AGY, 28)]) {
    expect((圖.match(/<animate attributeName="opacity"/g) ?? []).length).toBe(1)
    expect(圖.includes('#888780')).toBe(false)
  }
})


test('HUD 左側：兩家各自判斷，閒置顯示模型，工作中顯示經過時間', async () => {
  const agy有模型 = { ...agy基本, model: 'Gemini 4 Neon (XHigh)' }

  // 都閒置：各自的模型與推理深度
  expect(左側段落們(Codex基本, agy有模型)).toEqual([
    { 種類: 'GPT', 主文字: 'GPT 6.2 Sol', 副文字: 'Max', 工作中: false },
    { 種類: 'AGY', 主文字: 'Gemini 4 Neon', 副文字: 'XHigh', 工作中: false },
  ])

  // 只有 agy 在工作：Codex 照樣顯示模型；快速模式開著時加上「· 快速」
  // 工作中帶開始時間，經過的分:秒交給 elapsed.tsx 在畫面那端每秒自己跳
  expect(左側段落們({ ...Codex基本, isFast: true }, { ...agy有模型, isWorking: true, startedAt: 5000 })).toEqual([
    { 種類: 'GPT', 主文字: 'GPT 6.2 Sol', 副文字: 'Max · 快速', 工作中: false },
    { 種類: 'AGY', 主文字: 'Agy 工作中', 副文字: '', 工作中: true, 開始時間: 5000 },
  ])

  // 兩家同時工作：兩段都是工作狀態
  expect(左側段落們({ ...Codex基本, isWorking: true, startedAt: 3000 }, { ...agy有模型, isWorking: true, startedAt: 4000 })).toEqual([
    { 種類: 'GPT', 主文字: 'Codex 工作中', 副文字: '', 工作中: true, 開始時間: 3000 },
    { 種類: 'AGY', 主文字: 'Agy 工作中', 副文字: '', 工作中: true, 開始時間: 4000 },
  ])

  // 經過時間格式：分:秒，超過一小時 時:分:秒
  expect(經過時間文字(0)).toBe('0:00')
  expect(經過時間文字(125)).toBe('2:05')
  expect(經過時間文字(3723)).toBe('1:02:03')

  // 沒裝 Codex、agy 沒設定模型：用 agy 回報的實際模型
  expect(左側段落們({ ...Codex基本, isInstalled: false }, { ...agy基本, defaultModel: 'Orchestrator (Neon)' })).toEqual([
    { 種類: 'AGY', 主文字: 'Orchestrator (Neon)', 副文字: '', 工作中: false },
  ])

  // 沒登入：紅字「未登入」取代模型名稱，副文字是登入指令
  expect(左側段落們({ ...Codex基本, signedOut: true }, { ...agy有模型, signedOut: true })).toEqual([
    { 種類: 'GPT', 主文字: 'Codex 未登入', 副文字: '執行 codex login', 工作中: false, 未登入: true },
    { 種類: 'AGY', 主文字: 'Agy 未登入', 副文字: '執行 agy login', 工作中: false, 未登入: true },
  ])

  // agy 沒設定模型、也沒問到實際模型：標示為官方預設，不留空白
  expect(左側段落們({ ...Codex基本, isInstalled: false }, agy基本)).toEqual([
    { 種類: 'AGY', 主文字: '官方預設模型', 副文字: '', 工作中: false },
  ])
})

test('HUD：還沒有額度紀錄時只畫底軌，不會出錯', async () => {
  const GPT = GPT圖示資料(Codex基本)
  const AGY = AGY圖示資料({ ...agy基本, quotas: [] })
  expect(GPT.說明).toEqual(['Codex 閒置'])
  expect(AGY.說明).toEqual(['Antigravity 閒置'])
  // 沒有任何填色的弧線
  expect(單一圖示圖(GPT, 28).includes('stroke-dasharray')).toBe(false)
  expect(單一圖示圖(AGY, 28).includes('stroke-dasharray')).toBe(false)
})

test('agy 模型標籤：拆出推理深度；換模型時保留深度，沒有就用 High', async () => {
  expect(拆解agy模型('Gemini 4 Neon (XHigh)')).toEqual({ 模型: 'Gemini 4 Neon', 深度: 'XHigh' })
  // 括號裡不是推理深度的，整個當模型名稱
  expect(拆解agy模型('Orchestrator (Neon)')).toEqual({ 模型: 'Orchestrator (Neon)', 深度: '' })

  const 清單 = ['Gemini 4 Neon (High)', 'Gemini 4 Neon (Low)', 'Gemini 4 Carbon (Medium)', 'Gemini 4 Carbon (High)', 'Orchestrator (Neon)']
  expect(挑選agy標籤(清單, 'Gemini 4 Neon', 'Low')).toBe('Gemini 4 Neon (Low)')
  expect(挑選agy標籤(清單, 'Gemini 4 Carbon', 'Low')).toBe('Gemini 4 Carbon (High)')
  expect(挑選agy標籤(清單, 'Orchestrator (Neon)', 'Low')).toBe('Orchestrator (Neon)')
  expect(挑選agy標籤(清單, '不存在的模型', 'Low')).toBe('')
})

test('Orchestrator 可選模型：讀官方說明頁表格，預設排第一；表格外的文字不算，讀不到回 null', async () => {
  // 取自 antigravity.google/docs/models/ 的表格結構；執行列故意把預設放第二個
  const 網頁 = [
    '<table><thead><tr role="row"><th role="columnheader">Role</th><th role="columnheader">Supported models</th></tr></thead><tbody role="rowgroup">',
    '<tr role="row"><td role="rowheader" data-label="Role" data-label-auto="true"><strong>Orchestrator Model</strong> (planner)</td>',
    '<td role="cell" data-label="Responsibilities">Explores the codebase, writes the plan, and reviews progress</td>',
    '<td role="cell" data-label="Supported models" data-label-auto="true"><a href="#gemini-4-neon"><strong>Gemini 4 Neon</strong></a> (default), <a href="/blog/x"><strong>Gemini 4 Carbon</strong></a>, <strong>Claude Opus 5.5</strong></td></tr>',
    '<tr role="row"><td role="rowheader" data-label="Role"><strong>Executor Model</strong></td>',
    '<td role="cell" data-label="Responsibilities">Searches, edits files, runs builds and tests</td>',
    '<td role="cell" data-label="Supported models"><a href="#gemini-4-neon"><strong>Gemini 4 Neon</strong></a>, <a href="/blog/y"><strong>Gemini 4 Hydrogen</strong></a> (default), <strong>Claude Sonnet 5.5</strong></td></tr>',
    '</tbody></table>',
    '<p>To change the default <strong>Orchestrator Model</strong> and <strong>Executor Model</strong>, open <strong>Settings</strong></p>',
  ].join('\n')
  expect(解析協調模型(網頁)).toEqual({
    planner: ['Gemini 4 Neon', 'Gemini 4 Carbon', 'Claude Opus 5.5'],
    executor: ['Gemini 4 Hydrogen', 'Gemini 4 Neon', 'Claude Sonnet 5.5'],
  })

  // 頁面改版、找不到表格：回 null，沿用上次的清單
  expect(解析協調模型('<html><body>改版了</body></html>')).toBeNull()
})

test('Codex 顯示名稱：去掉 -、首字大寫，gpt 寫成 GPT、xhigh 寫成 XHigh', async () => {
  expect(Codex顯示名稱('gpt-6.2-sol')).toBe('GPT 6.2 Sol')
  expect(Codex顯示名稱('gpt-6-luna')).toBe('GPT 6 Luna')
  expect(Codex顯示名稱('xhigh')).toBe('XHigh')
  expect(Codex顯示名稱('ultra')).toBe('Ultra')
  // 沒讀到設定時的中文預設字樣原樣保留
  expect(Codex顯示名稱('（預設）')).toBe('（預設）')
})
test('Codex 交辦內容：跳過 AGENTS.md 與環境說明，取第一行並去掉 #；被切斷的行當作找不到', async () => {
  const 檔頭 = [
    '{"timestamp":"t","type":"session_meta","payload":{"source":"exec"}}',
    '{"timestamp":"t","type":"response_item","payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"系統提示"}]}}',
    '{"timestamp":"t","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"# AGENTS.md instructions for E:\\\\x"}]}}',
    '{"timestamp":"t","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"<environment_context>x</environment_context>"}]}}',
    '{"timestamp":"t","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"\\n# 任務：實作快取\\n\\n工作目錄：E:\\\\x"}]}}',
  ].join('\n')
  expect(找出交辦內容(檔頭)).toBe('任務：實作快取')
  expect(找出交辦內容(檔頭.slice(0, 檔頭.length - 20))).toBe('')
})

test('agy 對話標題：對應編號，(untitled) 當成空白，截斷的半個中文字換成…', async () => {
  const 輸出 = [
    'Saved conversations: 3 (total 4.0 MB)',
    '',
    'ID                                    SIZE      MODIFIED          STATUS  TITLE',
    '11111111-2222-4333-8444-555555555555  2.8 MB    2026-12-08 16:45  idle    請畫一張賽車\uFFFD',
    '22222222-3333-4444-8555-666666666666  992.0 KB  2026-12-08 16:45  idle    (untitled)',
    '33333333-4444-4555-8666-777777777777  736.0 KB  2026-12-08 16:08  running 用終端機執行 Start-Sleep',
  ].join('\r\n')
  const 標題 = 解析agy對話標題(輸出)
  expect(標題.get('11111111-2222-4333-8444-555555555555')).toBe('請畫一張賽車…')
  expect(標題.get('22222222-3333-4444-8555-666666666666')).toBe('')
  expect(標題.get('33333333-4444-4555-8666-777777777777')).toBe('用終端機執行 Start-Sleep')
  expect(標題.size).toBe(3)
})

test('工作中的大概進度：Codex 取最新一則進度說明的第一行，agy 數送出訊息後呼叫模型幾次', async () => {
  const 尾段 = [
    '{"timestamp":"2026-12-07T08:00:00.000Z","type":"event_msg","payload":{"type":"task_started"}}',
    '{"timestamp":"2026-12-07T08:00:01.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"AgentMessage","content":[{"type":"Text","text":"先核對規格"}]}}}',
    '{"timestamp":"2026-12-07T08:03:00.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"CommandExecution","command":["git","status"]}}}',
    '{"timestamp":"2026-12-07T08:05:00.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"AgentMessage","content":[{"type":"Text","text":"\\n測試 139 項通過，正在整合計價\\n細節"}]}}}',
  ].join('\n')
  expect(解析紀錄尾段(尾段).最新說明).toBe('測試 139 項通過，正在整合計價')
  expect(解析紀錄尾段(尾段.split('\n').slice(0, 1).join('\n')).最新說明).toBe(null)

  const agy紀錄 = [
    'I1208 16:44:11.112426  1 printmode.go:209] Print mode: starting (promptLength=633)',
    'I1208 16:44:11.200000  9 http_helpers.go:817] URL: https://x.googleapis.com/v1internal:loadCodeAssist',
    'I1208 16:44:12.700017  1 session.go:204] Print mode: conversation=11111111-2222-4333-8444-555555555555, sending message',
    'I1208 16:44:16.341844  2085 http_helpers.go:817] URL: https://x.googleapis.com/v1internal:streamGenerateContent?alt=sse',
    'I1208 16:44:43.978475  5021 http_helpers.go:817] URL: https://x.googleapis.com/v1internal:generateContent',
  ].join('\n')
  const 摘要 = 解析agy紀錄(agy紀錄)
  expect(摘要.回應次數).toBe(2)
  expect(摘要.對話編號).toBe('11111111-2222-4333-8444-555555555555')
})

test('有新版：比對主、次、修三段數字，讀不到或看不懂就當作沒有', async () => {
  expect(有新版('0.174.0', '0.175.0')).toBe(true)
  expect(有新版('0.174.0', '0.174.0')).toBe(false)
  expect(有新版('0.175.0', '0.174.9')).toBe(false)
  expect(有新版('0.9.0', '0.10.0')).toBe(true)
  expect(有新版('1.0.0-beta', '1.0.1')).toBe(true)
  expect(有新版('', '0.175.0')).toBe(false)
  expect(有新版('0.174.0', '')).toBe(false)
  expect(有新版('abc', '0.175.0')).toBe(false)
})
