import type { FsEntry } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const 現在 = Date.parse('2026-12-07T09:00:00.000Z')
const 家 = 'C:/Users/t/.codex'
const 設定 = 'model = "gpt-6.2-sol"\nmodel_reasoning_effort = "ultra"\nservice_tier = "priority"\n'
const 模型快取 = JSON.stringify({
  models: [
    { slug: 'gpt-6.2-sol', visibility: 'list', supported_reasoning_levels: [{ effort: 'high' }, { effort: 'max' }, { effort: 'ultra' }] },
    { slug: 'gpt-6-luna', visibility: 'list', supported_reasoning_levels: [{ effort: 'high' }, { effort: 'max' }] },
    { slug: 'secret', visibility: 'hide', supported_reasoning_levels: [] },
  ],
})
const 紀錄 = [
  '{"timestamp":"2026-12-07T08:57:00.000Z","type":"event_msg","payload":{"type":"task_started"}}',
  '{"timestamp":"2026-12-07T08:57:01.000Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"整理報表"}]}}',
  '{"timestamp":"2026-12-07T08:58:00.000Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":33.0,"window_minutes":10080,"resets_at":1796891397}}}}',
].join('\n')

// powershell 查 codex app-server 額度時印出的回應行
// tasklist 的回應：系統裡有沒有 Codex 主程式 codex.exe（工作中時用它確認任務不是被中途停止）
const 行程清單回應 = (有主程式: boolean) => ({
  value: {
    exitCode: 0,
    stdout: '"System Idle Process","0","Services","0","8 K"\r\n' + (有主程式 ? '"codex.exe","9001","Console","1","90,000 K"\r\n' : ''),
    stderr: '',
    isStdoutTruncated: false,
    isStderrTruncated: false,
  },
})
const Codex額度回應 = (已用: number, 分鐘 = 10080, 重置秒 = 1796891397) => ({
  value: {
    exitCode: 0,
    stdout: `{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":${已用},"windowDurationMins":${分鐘},"resetsAt":${重置秒}},"secondary":null}}}\r\n`,
    stderr: '',
    isStdoutTruncated: false,
    isStderrTruncated: false,
  },
})

const agy額度輸出 = [
  'Gemini Models\tWeekly Limit Remaining\t80%\t2026-12-15T01:32:26Z',
  'Gemini Models\tFive Hour Limit Remaining\t100%\t2026-12-08T06:32:26Z',
  'Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z',
  'Claude and GPT models\tFive Hour Limit Remaining\t90%\t2026-12-08T06:32:26Z',
  '',
].join('\r\n')

const agy模型輸出 = [
  'gemini-4-neon-high\tGemini 4 Neon (High)',
  'gemini-4-neon-low\tGemini 4 Neon (Low)',
  'gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)',
  'gemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)',
  'gemini-4-carbon-high\tGemini 4 Carbon (High)',
  'gemini-pro-orchestrator-neon\tOrchestrator (Neon)',
  'gemini-pro-orchestrator\tOrchestrator (Carbon)',
  'gemini-pro-orchestrator-argon\tOrchestrator (Argon)',
  '',
].join('\r\n')

const 面板 = {
  plugin: 'cli-panel',
  component: 'Pane',
  requestId: 'cli-panel',
  props: {
    title: 'CLI 狀態',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('面板畫出 Codex 與 agy 卡片、額度，選單會寫回設定檔', async ($, on) => {
  const 寫入紀錄: { path: string; text: string; ifVersion?: number }[] = []

  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  const 開啟紀錄: string[] = []
  on('ui.open', (_, e) => {
    開啟紀錄.push(e.id)
    return { value: { isPlaced: true } }
  })
  const 提示紀錄: string[] = []
  on('ui.toast', (_, e) => {
    提示紀錄.push(String((e as { text?: string }).text ?? JSON.stringify(e)))
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    if (e.name === 'LOCALAPPDATA') return { value: 'C:\\Users\\t\\AppData\\Local' }
    return { value: undefined }
  })
  // 模擬時鐘：advance 會真的觸發 after／every，用來檢查什麼時候才讀檔、跑 agy
  const 時鐘 = mock.clock(on, { now: 現在 })
  const agy指令紀錄: string[][] = []
  on('process.run', (_, e) => {
    if (e.argv[0] === 'powershell.exe') return Codex額度回應(33)
    if (e.argv[0] === 'tasklist') return 行程清單回應(true)
    agy指令紀錄.push([...e.argv])
    const 輸出 = e.argv[1] === 'models' ? agy模型輸出 : agy額度輸出
    return { value: { exitCode: 0, stdout: 輸出, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  // 官方模型說明頁：Orchestrator 決策、執行的可選模型從這裡抓；其他網址當作查不到
  const 查詢網址: string[] = []
  on('http.fetch', (_, e) => {
    查詢網址.push(e.url)
    if (!e.url.startsWith('https://antigravity.google/docs/models/')) return { value: { status: 404, ok: false, headers: {}, text: '' } }
    const 說明頁 = [
      '<tr role="row"><td role="rowheader"><strong>Orchestrator Model</strong> (planner)</td><td data-label="Supported models"><strong>Gemini 4 Neon</strong></a> (default), <strong>Gemini 4 Carbon</strong>, <strong>Claude Opus 5.5</strong></td></tr>',
      '<tr role="row"><td role="rowheader"><strong>Executor Model</strong></td><td data-label="Supported models"><strong>Gemini 4 Hydrogen</strong></a> (default), <strong>Gemini 4 Neon</strong>, <strong>Claude Sonnet 5.5</strong></td></tr>',
    ].join('')
    return { value: { status: 200, ok: true, headers: {}, text: 說明頁 } }
  })
  // agy 的 settings.json：其他設定要原樣保留
  let agy設定 ='{\n  "permissions": { "allow": ["Bash(ls)"] },\n  "model": "Gemini 4 Hydrogen (Low)"\n}\n'
  // 引擎交給 hook 的路徑是 Windows 反斜線格式
  const 路徑 = (原始: string) => 原始.replace(/\\/g, '/')
  on('fs.list', (_, e) => {
    if (路徑(e.path) === `${家}/sessions`) return { value: [{ name: '2026', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026`) return { value: [{ name: '12', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026/12`) return { value: [{ name: '07', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    return { value: [{ name: 'rollout-a.jsonl', kind: 'file', size: 紀錄.length, mtimeMs: 現在 - 5000 }] as FsEntry[] }
  })
  // config.toml 寫入後，下次讀到的就是新內容
  let Codex設定 = 設定
  let 紀錄讀取次數 = 0
  on('fs.read', (_, e) => {
    if (e.path.endsWith('config.toml')) return { value: Codex設定 }
    if (e.path.endsWith('models_cache.json')) return { value: 模型快取 }
    if (e.path.endsWith('settings.json')) return { value: agy設定 }
    if (e.path.endsWith('plugin.json')) return { value: '{"name":"cli-panel","version":"0.13.0"}' }
    紀錄讀取次數++
    return { value: 紀錄 }
  })
  on('fs.exists', () => ({ value: true }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 設定.length, mtimeMs: 現在, isLink: false, version: 7 } }))
  // 每次寫入設定檔前，會先把上一版複製成備份
  const 備份紀錄: string[] = []
  on('fs.copy', (_, e) => {
    備份紀錄.push(路徑(e.to))
    return { value: undefined }
  })
  on('fs.write', (_, e) => {
    寫入紀錄.push({ path: e.path, text: e.text, ifVersion: e.ifVersion })
    if (e.path.endsWith('settings.json')) agy設定 = e.text
    if (e.path.endsWith('config.toml')) Codex設定 = e.text
    // 帶 ifVersion 的寫入要回報新版本，否則引擎當成寫入失敗
    return { value: { isSet: true, version: 8 } }
  })

  // 介面語言存成中文：測試裡的 PowerShell 是模擬的，自動偵測會失敗而改用英文
  mock.store(on, { language: 'zh' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  // 新對話不自動打開面板，也不啟動 agy（只檢查有沒有安裝）；Codex 紀錄檔讀檔頭（判斷是不是子代理）、尾段、交辦內容各一次
  expect(開啟紀錄).toHaveLength(0)
  expect(agy指令紀錄).toEqual([])
  expect(紀錄讀取次數).toBe(3)

  // 橫列平常隱藏，/cli-panel 叫出來
  const 橫列屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }
  const 隱藏時 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 橫列屬性 })
  expect(await 隱藏時.find({ type: 'Svg' })).toBeUndefined()
  await 隱藏時.unmount()
  // 橫列沒顯示時，時間過去也不定時讀檔、不跑 agy
  await 時鐘.advance(10000)
  expect(紀錄讀取次數).toBe(3)
  expect(agy指令紀錄).toEqual([])

  // 叫出橫列後馬上讀一次 agy 額度與模型清單
  await $.command.run({ command: 'cli-panel', args: '' } as never)
  await 時鐘.settle()
  // usage、models（接著 --version）與 conversations list（近期任務的標題）同時啟動，先後不固定，排序後比對
  expect(agy指令紀錄.map(指令 => 指令[1]).sort()).toEqual(['--version', 'conversations', 'models', 'usage'])

  // Codex 在工作：每秒檢查一次，但紀錄檔大小與修改時間沒變，就沿用上次結果不重讀
  await 時鐘.advance(3000)
  await 時鐘.advance(3000)
  expect(紀錄讀取次數).toBe(3)

  // 額度與模型清單不定時查：過了 10 分鐘也不會再跑 agy
  const 打開時的agy指令數 = agy指令紀錄.length
  await 時鐘.advance(10 * 60 * 1000)
  expect(agy指令紀錄.length).toBe(打開時的agy指令數)

  // 輸入框上方橫列：GPT 與 AGY 兩個 LOGO 加外圈額度，按齒輪打開面板
  const 橫列 = await $.ui.mount({
    plugin: 'cli-panel',
    component: 'AbovePrompt',
    surface: 'desktop',
    props: 橫列屬性,
  })
  // 兩家各一張圖，狀態與額度寫在各自的說明文字裡；Codex 工作中，LOGO 有呼吸動畫
  const HUD圖示 = await 橫列.findAll({ type: 'Svg' })
  expect(HUD圖示).toHaveLength(2)
  // 08:57 開始，現在是 09:10 多（前面隱藏時過了 10 秒、打開後又過了 10 分 6 秒）
  expect(JSON.stringify(HUD圖示[0])).toContain('Codex 工作中，每週額度剩 67%')
  expect(JSON.stringify(HUD圖示[0])).toContain('animate')
  // 圖示用一般圖片畫，不用內嵌框架（isInteractive），重畫時才不會重新載入而閃動
  expect(JSON.stringify(HUD圖示).includes('isInteractive')).toBe(false)
  expect(JSON.stringify(HUD圖示[1])).toContain('Antigravity 閒置，Gemini 5 小時額度剩 100%，Gemini 每週額度剩 80%')
  // 左側文字：Codex 在工作，經過時間交給 elapsed.tsx 從 08:57 開始自己跳秒；agy 閒置顯示模型與推理深度
  const 計時 = JSON.stringify(await 橫列.findAll({ type: 'Client' }))
  expect(計時).toContain('elapsed.tsx')
  expect(計時).toContain('Codex 工作中')
  expect(計時).toContain(`"開始時間":${Date.parse('2026-12-07T08:57:00.000Z')}`)
  expect(JSON.stringify(await 橫列.findAll({ type: 'Text' }))).toContain('Gemini 4 Hydrogen')
  // 終端機沒有 Svg（元件表補上的 Svg 畫成空白）：不放圖示，改在右邊顯示額度文字
  const 終端機橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'terminal', props: 橫列屬性 })
  expect(await 終端機橫列.find({ type: 'Svg' })).toBeUndefined()
  expect(JSON.stringify(await 終端機橫列.findAll({ type: 'Text' }))).toContain('每週額度剩 67%')
  // 終端機的按鈕用中文字，符號寬度不一會讓可點位置跑掉
  const 終端機文字 = (await 終端機橫列.findAll({ type: 'Text' })).map(文字 => 文字.text)
  expect(終端機文字).toEqual(expect.arrayContaining(['重整', '設定', '關閉']))
  expect(終端機文字.some(文字 => /[↻⚙✕]/.test(文字 ?? ''))).toBe(false)
  await 終端機橫列.unmount()

  // 按 ↻ 重新整理：重讀 agy 額度、模型清單、版本與近期任務的標題
  await 橫列.press({ key: 'cli-refresh' })
  await 時鐘.settle()
  expect(agy指令紀錄.length).toBe(打開時的agy指令數 + 4)

  await 橫列.press({ key: 'cli-settings' })
  expect(開啟紀錄).toEqual(['cli-panel'])

  // 按「關閉」收起橫列
  await 橫列.press({ key: 'cli-hide' })
  expect(await 橫列.find({ type: 'Svg' })).toBeUndefined()
  await 橫列.unmount()
  let ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  // 測試環境裡已開著的面板不會跟著狀態重畫，換設定後重開一次再操作
  const 重開面板 = async () => {
    await ui.unmount()
    ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  }

  // 工作中：「已執行」的分:秒交給 elapsed.tsx、額度 33%；兩張卡片各有一個額度圓環 LOGO，Codex 的在呼吸
  const 面板計時 = JSON.stringify(await ui.findAll({ type: 'Client' }))
  expect(面板計時).toContain('工作中 · 已執行')
  expect(面板計時).toContain(`"開始時間":${Date.parse('2026-12-07T08:57:00.000Z')}`)
  // 只數兩家的 LOGO，不含近期任務裡工作中那一筆的轉圈圖示
  const 圖示們 = (await ui.findAll({ type: 'Svg' })).filter(圖 => !JSON.stringify(圖).includes('"alt":"工作中"'))
  expect(圖示們).toHaveLength(2)
  expect(JSON.stringify(圖示們[0])).toContain('Codex 工作中')
  // 最上方一列只剩重新整理按鈕（重讀完就不顯示「更新中…」）；更新時間寫在兩張卡片「額度」小標題右邊（現在 09:10 是本機 17:10）
  expect(await ui.find({ type: 'Text', text: '更新中…' })).toBeUndefined()
  expect(await ui.findAll({ type: 'Text', text: '更新於 12/7 17:10' })).toHaveLength(2)
  // 兩張卡片都分成額度、近期任務、設定三個小標題區塊
  for (const 區名 of ['額度', '近期任務', '設定']) expect(await ui.findAll({ type: 'Text', text: new RegExp(`^${區名}$`) })).toHaveLength(2)
  expect(JSON.stringify(await ui.findAll({ type: 'Button' }))).toContain('pane-refresh')
  expect(JSON.stringify(圖示們[0])).toContain('animate')
  expect(JSON.stringify(圖示們).includes('isInteractive')).toBe(false)
  expect(JSON.stringify(圖示們[1])).toContain('Antigravity 閒置')
  // 測試環境把 Progress 畫成 Box 加 Text
  expect(await ui.find({ type: 'Text', text: /剩 67%/ })).toBeDefined()

  // agy 卡片：直接呼叫安裝位置的 agy.exe usage，額度翻成中文標籤，沒用過的額度寫「尚未使用」
  const agy執行檔 = 'C:\\Users\\t\\AppData\\Local\\agy\\bin\\agy.exe'
  expect(agy指令紀錄.some(指令 => 指令[0] === agy執行檔 && 指令[1] === 'usage')).toBe(true)
  expect(agy指令紀錄.some(指令 => 指令[0] === agy執行檔 && 指令[1] === 'models')).toBe(true)
  expect(await ui.find({ type: 'Text', text: /剩 80%/ })).toBeDefined()
  // Claude／GPT 額度只用一行文字，和 Gemini 長條一樣 5 小時在前（agy usage 輸出是每週在前）
  expect(await ui.find({ type: 'Text', text: 'Claude／GPT：5 小時 90%・每週 100%' })).toBeDefined()
  // 卡片標題用全名 Antigravity
  expect(await ui.find({ type: 'Text', text: 'Antigravity' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /讀取失敗/ })).toBeUndefined()
  // 模型與推理深度選單顯示和狀態列一樣的寫法，值仍是設定檔用的代號
  const Codex選單 = JSON.stringify(await ui.findAll({ type: 'Select' }))
  expect(Codex選單).toContain('{"value":"gpt-6.2-sol","label":"GPT 6.2 Sol"}')
  expect(Codex選單).toContain('{"value":"ultra","label":"Ultra"}')

  // 改推理深度 → 寫回 config.toml，帶版本避免覆蓋別人的寫入
  await $.ui.select({ plugin: 'cli-panel', key: 'effort', value: 'max' })
  const 最後寫入 = 寫入紀錄[寫入紀錄.length - 1]
  expect(路徑(最後寫入?.path ?? '')).toBe(`${家}/config.toml`)
  expect(最後寫入?.text).toContain('model_reasoning_effort = "max"')
  expect(最後寫入?.ifVersion).toBe(7)

  // 換成不支援 ultra 的模型 → 推理深度一起改成該模型最高等級
  await $.ui.select({ plugin: 'cli-panel', key: 'model', value: 'gpt-6-luna' })
  const 換模型 = 寫入紀錄[寫入紀錄.length - 1]
  expect(換模型?.text).toContain('model = "gpt-6-luna"')
  expect(換模型?.text).toContain('model_reasoning_effort = "max"')
  // 每次寫入前都把上一版備份在旁邊
  expect(備份紀錄[備份紀錄.length - 1]).toBe(`${家}/config.toml.bak-cli-panel`)

  // 寫入後畫面要換成新值：重開面板再選回原本的模型，會真的寫回去（狀態沒更新的話會被當成沒變而略過）
  await 時鐘.settle()
  await 重開面板()
  await $.ui.select({ plugin: 'cli-panel', key: 'model', value: 'gpt-6.2-sol' })
  expect(寫入紀錄[寫入紀錄.length - 1]?.text).toContain('model = "gpt-6.2-sol"')

  // 選「Codex 預設」→ 刪掉 model 那一行
  await 時鐘.settle()
  await 重開面板()
  await $.ui.select({ plugin: 'cli-panel', key: 'model', value: '（預設）' })
  expect(寫入紀錄[寫入紀錄.length - 1]?.text.includes('model = ')).toBe(false)
  await 時鐘.settle()
  await 重開面板()

  // 關快速模式 → 刪掉 service_tier
  await $.ui.select({ plugin: 'cli-panel', key: 'fast', value: 'off' })
  expect(寫入紀錄[寫入紀錄.length - 1]?.text.includes('service_tier')).toBe(false)

  // agy 換模型 → 保留目前推理深度 Low，寫回 settings.json 的 model（標籤），其他設定保留，帶版本
  const agy寫入 = () => 寫入紀錄[寫入紀錄.length - 1]
  await $.ui.select({ plugin: 'cli-panel', key: 'agy-model', value: 'Gemini 4 Neon' })
  expect(路徑(agy寫入()?.path ?? '')).toBe('C:/Users/t/.gemini/antigravity-cli/settings.json')
  expect(JSON.parse(agy寫入()?.text ?? '{}')).toEqual({ permissions: { allow: ['Bash(ls)'] }, model: 'Gemini 4 Neon (Low)' })
  expect(agy寫入()?.ifVersion).toBe(7)

  // agy 改推理深度
  await 重開面板()
  await $.ui.select({ plugin: 'cli-panel', key: 'agy-effort', value: 'High' })
  expect(JSON.parse(agy寫入()?.text ?? '{}').model).toBe('Gemini 4 Neon (High)')

  // Orchestrator：模型本身沒有推理深度選單，改出現決策、執行各一組「模型＋深度」
  // （兩張卡片各一個使用開關、Codex 三個、agy 模型一個、決策兩個、執行兩個）
  await 重開面板()
  // agy models 的 Orchestrator (Neon)、(Carbon)、(Argon) 合併成一列「Orchestrator」，和 agy 的 /model、桌面版一樣
  const 模型選單 = JSON.stringify(await ui.findAll({ type: 'Select' }))
  expect(模型選單.split('"value":"Orchestrator"').length - 1).toBe(1)
  expect(模型選單.includes('Orchestrator (Argon)')).toBe(false)
  // 還沒選決策模型：寫入官方預設決策模型（Gemini 4 Neon）對應的完整名稱
  await $.ui.select({ plugin: 'cli-panel', key: 'agy-model', value: 'Orchestrator' })
  expect(JSON.parse(agy寫入()?.text ?? '{}').model).toBe('Orchestrator (Neon)')
  await 重開面板()
  // 兩家共 10 個，加上最上方的語言選單
  expect(await ui.findAll({ type: 'Select' })).toHaveLength(11)
  // 決策、執行的可選模型與預設來自官方說明頁
  expect(查詢網址).toContain('https://antigravity.google/docs/models/')
  const 協調選單 = JSON.stringify(await ui.findAll({ type: 'Select' }))
  expect(協調選單).toContain('（Antigravity 預設：Gemini 4 Neon）')
  expect(協調選單).toContain('（Antigravity 預設：Gemini 4 Hydrogen）')

  // 決策模型換 Carbon → 寫進 orchestrator.planner，深度沒指定就用 High
  await $.ui.select({ plugin: 'cli-panel', key: 'agy-planner', value: 'Gemini 4 Carbon' })
  expect(JSON.parse(agy寫入()?.text ?? '{}').orchestrator).toEqual({ planner: 'Gemini 4 Carbon (High)' })

  // 換成一般模型再選回 Orchestrator：寫入跟決策模型同名的 Orchestrator (Carbon)
  await 重開面板()
  await $.ui.select({ plugin: 'cli-panel', key: 'agy-model', value: 'Gemini 4 Neon' })
  await 重開面板()
  await $.ui.select({ plugin: 'cli-panel', key: 'agy-model', value: 'Orchestrator' })
  expect(JSON.parse(agy寫入()?.text ?? '{}').model).toBe('Orchestrator (Carbon)')

  // 執行模型沒設定時選深度 → 用預設的 Hydrogen 加上這個深度
  await 重開面板()
  await $.ui.select({ plugin: 'cli-panel', key: 'agy-executor-effort', value: 'Medium' })
  expect(JSON.parse(agy寫入()?.text ?? '{}').orchestrator).toEqual({ planner: 'Gemini 4 Carbon (High)', executor: 'Gemini 4 Hydrogen (Medium)' })

  // 決策改回「agy 預設」→ 只刪掉 planner，執行模型保留
  await 重開面板()
  await $.ui.select({ plugin: 'cli-panel', key: 'agy-planner', value: '' })
  expect(JSON.parse(agy寫入()?.text ?? '{}').orchestrator).toEqual({ executor: 'Gemini 4 Hydrogen (Medium)' })

  // 選「agy 預設」→ 刪掉 model 鍵，其他設定保留
  await 重開面板()
  await $.ui.select({ plugin: 'cli-panel', key: 'agy-model', value: '' })
  expect(JSON.parse(agy寫入()?.text ?? '{}')).toEqual({
    permissions: { allow: ['Bash(ls)'] },
    orchestrator: { executor: 'Gemini 4 Hydrogen (Medium)' },
  })

  // 所有寫入都成功，沒有出現「沒有寫入」的提示
  expect(提示紀錄.filter(提示 => 提示.includes('沒有寫入'))).toEqual([])

  await ui.unmount()

  // 小視窗：只有兩家的圖示與狀態，沒有下拉選單
  const 小 = await $.ui.mount({ ...面板, props: { ...面板.props, placement: 'widget' }, surface: 'desktop' })
  expect(await 小.findAll({ type: 'Svg' })).toHaveLength(2)
  expect(JSON.stringify(await 小.findAll({ type: 'Client' }))).toContain('工作中 · 已執行')
  expect(await 小.findAll({ type: 'Select' })).toHaveLength(0)
  await 小.unmount()
})

test('Codex 與 agy 都沒安裝：HUD 與面板只顯示提示，也不會去跑 agy', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    if (e.name === 'LOCALAPPDATA') return { value: 'C:\\Users\\t\\AppData\\Local' }
    return { value: undefined }
  })
  on('clock.after', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 現在 }))
  on('fs.exists', () => ({ value: false }))
  const 執行紀錄: string[][] = []
  on('process.run', (_, e) => {
    執行紀錄.push([...e.argv])
    return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  // 介面語言存成中文：測試裡的 PowerShell 是模擬的，自動偵測會失敗而改用英文
  mock.store(on, { language: 'zh' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'cli-panel', args: '' } as never)

  const 橫列 = await $.ui.mount({
    plugin: 'cli-panel',
    component: 'AbovePrompt',
    surface: 'desktop',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} },
  })
  expect(await 橫列.find({ type: 'Svg' })).toBeUndefined()
  // HUD 用 Agy，側邊面板用 Antigravity
  expect(await 橫列.find({ type: 'Text', text: '沒有偵測到 Codex 或 Agy' })).toBeDefined()
  await 橫列.unmount()

  const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /沒有偵測到 Codex 或 Antigravity/ })).toBeDefined()
  // 只剩最上方的語言選單
  expect(await ui.findAll({ type: 'Select' })).toHaveLength(1)
  await ui.unmount()
  expect(執行紀錄).toEqual([])
})

test('介面語言：沒存過時依 Windows 顯示語言，查不到用英文；面板選單切換並存起來', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 現在 }))
  on('fs.exists', () => ({ value: false }))
  // Windows 顯示語言：依序回 en-US、zh-TW、查詢失敗
  const 顯示語言們 = ['en-US', 'zh-TW', '']
  const 查詢指令: string[][] = []
  on('process.run', (_, e) => {
    查詢指令.push([...e.argv])
    const 名稱 = 顯示語言們.shift() ?? ''
    return { value: { exitCode: 名稱 ? 0 : 1, stdout: `${名稱}\r\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  // 存放區自己模擬，才能直接看存了什麼、清掉重測
  const 存的: Record<string, unknown> = {}
  on('store.get', (_, e) => ({ value: 存的[e.key] }))
  on('store.set', (_, e) => {
    存的[e.key] = e.value
    return { value: undefined }
  })
  const 橫列屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }
  const 橫列文字 = async (surface: 'desktop' | 'terminal') => {
    const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface, props: 橫列屬性 })
    const 文字們 = (await 橫列.findAll({ type: 'Text' })).map(項 => 項.text)
    await 橫列.unmount()
    return 文字們
  }

  // en-US：英文，並存起來，下次開新對話不再查
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(查詢指令).toHaveLength(1)
  expect(查詢指令[0]?.join(' ')).toContain('Get-UICulture')
  expect(存的.language).toBe('en')
  const 回覆 = await $.command.run({ command: 'cli-panel', args: '' } as never)
  expect(JSON.stringify(回覆)).toContain('status bar is now shown')
  expect(await 橫列文字('desktop')).toContain('Codex or Agy not detected')
  expect(await 橫列文字('terminal')).toEqual(expect.arrayContaining(['Refresh', 'Settings', 'Close']))

  // 面板：語言選單目前是英文；選繁體中文後畫面跟著換、存起來
  const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Codex or Antigravity not detected/ })).toBeDefined()
  expect(JSON.stringify(await ui.findAll({ type: 'Select' }))).toContain('"label":"Language"')
  expect(await ui.find({ type: 'Text', text: 'cli-panel settings' })).toBeDefined()
  await $.ui.select({ plugin: 'cli-panel', key: 'pane-language', value: 'zh' })
  expect(await ui.find({ type: 'Text', text: /沒有偵測到 Codex 或 Antigravity/ })).toBeDefined()
  expect(JSON.stringify(await ui.findAll({ type: 'Select' }))).toContain('"label":"語言"')
  expect(await ui.find({ type: 'Text', text: 'cli-panel 設定' })).toBeDefined()
  await ui.unmount()
  expect(存的.language).toBe('zh')
  expect(await 橫列文字('desktop')).toContain('沒有偵測到 Codex 或 Agy')

  // 存過就沿用，不再查 Windows 顯示語言
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(查詢指令).toHaveLength(1)

  // 沒存過：zh-TW 用中文；查詢失敗用英文
  delete 存的.language
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(存的.language).toBe('zh')
  delete 存的.language
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(存的.language).toBe('en')
  expect(查詢指令).toHaveLength(3)
})

test('agy 沒有設定檔：問 agy 實際模型，Orchestrator 選單照樣出現', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    if (e.name === 'LOCALAPPDATA') return { value: 'C:\\Users\\t\\AppData\\Local' }
    return { value: undefined }
  })
  const 時鐘 = mock.clock(on, { now: 現在 })
  // 上次對話從官方說明頁抓到的決策／執行清單；這次說明頁讀到了卻看不懂（改版）
  mock.store(on, { language: 'zh', orchestratorModels: { planner: ['Gemini 4 Carbon', 'Gemini 4 Neon'], executor: ['Gemini 4 Hydrogen'] } })
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: '<html><body>改版了</body></html>' } }))
  // 沒裝 Codex、agy 有裝但沒有 settings.json
  on('fs.exists', (_, e) => ({ value: e.path.endsWith('agy.exe') }))
  const 執行紀錄: string[][] = []
  on('process.run', (_, e) => {
    if (e.argv[0] === 'powershell.exe') return Codex額度回應(33)
    執行紀錄.push([...e.argv])
    let 輸出 = agy額度輸出
    if (e.argv[1] === 'models') 輸出 = agy模型輸出
    if (e.argv[1] === '-p') 輸出 = 'gemini-pro-orchestrator-neon\tOrchestrator (Neon)\r\n'
    return { value: { exitCode: 0, stdout: 輸出, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // 開新對話不啟動 agy
  expect(執行紀錄).toEqual([])

  // 沒開過狀態列就直接開面板：第一次畫面板才去讀 agy，讀完重開面板看結果
  const 先開 = await $.ui.mount({ ...面板, surface: 'desktop' })
  await 時鐘.settle()
  await 先開.unmount()
  const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  // 只有 agy 一張卡片
  expect(await ui.findAll({ type: 'Svg' })).toHaveLength(1)
  const 選單 = JSON.stringify(await ui.findAll({ type: 'Select' }))
  expect(選單).toContain('（Antigravity 預設：Orchestrator (Neon)）')
  expect(選單).toContain('agy-planner')
  expect(選單).toContain('agy-executor')
  // 說明頁看不懂：沿用上次存下的清單，並提示可能改版
  expect(選單).toContain('（Antigravity 預設：Gemini 4 Carbon）')
  expect(await ui.find({ type: 'Text', text: /看不懂官方模型說明頁/ })).toBeDefined()
  await ui.unmount()
  expect(執行紀錄.filter(指令 => 指令[1] === '-p' && 指令[2] === '/model')).toHaveLength(1)
})

test('執行 codex exec 時自動顯示狀態列，其他 codex 指令不會', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  // 開場偵測到 Codex 與 agy 都有裝，HUD 才會畫圖示
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('fs.exists', () => ({ value: true }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 現在 }))
  on('tool.call', () => ({ result: {} }))
  // 介面語言存成中文：測試裡的 PowerShell 是模擬的，自動偵測會失敗而改用英文
  mock.store(on, { language: 'zh' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const 屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }
  const 看狀態列 = async () => {
    const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 屬性 })
    const 文字 = await 橫列.find({ type: 'Svg' })
    await 橫列.unmount()
    return 文字
  }

  await $.tool.call({ tool: 'PowerShell', command: 'codex features list' })
  expect(await 看狀態列()).toBeUndefined()

  await $.tool.call({ tool: 'PowerShell', command: 'codex exec --skip-git-repo-check "畫一張圖"' })
  expect(await 看狀態列()).toBeDefined()
})

test('agy：讀紀錄檔判斷工作中，背景執行也看得到；agy usage 的紀錄不算工作', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    if (e.name === 'LOCALAPPDATA') return { value: 'C:\\Users\\t\\AppData\\Local' }
    return { value: undefined }
  })
  const 時鐘 = mock.clock(on, { now: 現在 })
  // 只看 agy
  mock.store(on, { language: 'zh', enabledTools: { codex: false, agy: true } })
  on('fs.exists', () => ({ value: true }))
  const 路徑 = (原始: string) => 原始.replace(/\\/g, '/')
  const 紀錄資料夾 = 'C:/Users/t/.gemini/antigravity-cli/log'
  // 任務 16:57:00 開始、最後一行 16:59:59（本機時間），檔案 1 秒前寫入 → 已跑 3 分鐘；查額度的紀錄沒有 Print mode
  let 任務紀錄 = 'I1207 16:57:00.000000       1 printmode.go:209] Print mode: starting (promptLength=10)\nI1207 16:57:01.500000       1 session.go:204] Print mode: conversation=abc, sending message\nI1207 16:59:59.000000       9 server.go:1] 工作中'
  let 任務修改時間 = 現在 - 1000
  const 額度紀錄 = 'I1207 16:59:57.000000       1 server.go:1] ListConversations\nI1207 16:59:58.000000       1 server.go:5144] Language server shutting down'
  on('fs.list', (_, e) => {
    if (路徑(e.path) !== 紀錄資料夾) return { value: [] as FsEntry[] }
    return {
      value: [
        { name: 'cli-20261207_165700.log', kind: 'file', size: 任務紀錄.length, mtimeMs: 任務修改時間 },
        { name: 'cli-20261207_165957.log', kind: 'file', size: 額度紀錄.length, mtimeMs: 現在 - 2000 },
        { name: 'cli.log', kind: 'file', size: 0, mtimeMs: 現在 },
      ] as FsEntry[],
    }
  })
  on('fs.read', (_, e) => {
    if (e.path.endsWith('settings.json')) return { value: '{"model":"Gemini 4 Neon (High)"}' }
    if (e.path.endsWith('cli-20261207_165700.log')) return { value: 任務紀錄 }
    return { value: 額度紀錄 }
  })
  const agy指令: string[] = []
  // 系統裡有沒有 agy 主程式 agy.exe：工作中時用它確認任務不是被中途停止
  let 有agy主程式 = true
  on('process.run', (_, e) => {
    if (e.argv[0] === 'powershell.exe') return Codex額度回應(33)
    if (e.argv[0] === 'tasklist') {
      const 清單 = '"System Idle Process","0","Services","0","8 K"\r\n' + (有agy主程式 ? '"agy.exe","7001","Console","1","80,000 K"\r\n' : '')
      return { value: { exitCode: 0, stdout: 清單, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    agy指令.push(e.argv[1] ?? '')
    const 輸出 = e.argv[1] === 'models' ? agy模型輸出 : agy額度輸出
    return { value: { exitCode: 0, stdout: 輸出, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const 橫列屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }
  // HUD 的文字加上計時元件（工作中的經過時間由 elapsed.tsx 自己跳秒）
  const 看HUD文字 = async () => {
    const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 橫列屬性 })
    const 文字 = JSON.stringify(await 橫列.findAll({ type: 'Text' })) + JSON.stringify(await 橫列.findAll({ type: 'Client' }))
    await 橫列.unmount()
    return 文字
  }
  const 看agy狀態 = async () => {
    const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
    const 全部 = await ui.findAll({ type: 'Text', text: /^(工作中|閒置)/ })
    const 計時 = JSON.stringify(await ui.findAll({ type: 'Client' }))
    await ui.unmount()
    return 全部[全部.length - 1]?.text ?? 計時
  }

  // Claude 的指令早已轉到背景回來了，紀錄檔仍顯示任務在跑
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'cli-panel', args: '' } as never)
  await 時鐘.settle()
  // 16:57:00 開始、最後一行 16:59:59、檔案 1 秒前寫入 → 往回推出 3 分鐘前開始
  const 工作中HUD = await 看HUD文字()
  expect(工作中HUD).toContain('Agy 工作中')
  expect(工作中HUD).toContain(`"開始時間":${現在 - 180000}`)
  expect(await 看agy狀態()).toContain('工作中 · 已執行')

  // 紀錄繼續寫入、修改時間有幾毫秒誤差：開始時間沿用原本的，畫面完全不變（不會每秒重畫讓按鈕閃動）
  任務紀錄 += '\nI1207 17:00:00.500000       9 server.go:1] 還在工作'
  任務修改時間 = 現在 + 1503
  await 時鐘.advance(1000)
  expect(await 看HUD文字()).toBe(工作中HUD)

  // agy 被中途停止：紀錄檔沒有結束標記，但系統裡已經沒有 agy.exe → 幾秒內變回閒置，近期任務不再轉圈
  有agy主程式 = false
  await 時鐘.advance(6000)
  await 時鐘.settle()
  expect(await 看HUD文字()).not.toContain('Agy 工作中')
  const 停止後面板 = await $.ui.mount({ ...面板, surface: 'desktop' })
  const 停止後圖示 = JSON.stringify(await 停止後面板.findAll({ type: 'Svg' }))
  await 停止後面板.unmount()
  expect(停止後圖示).not.toContain('animateTransform')

  // agy 主程式還在：照紀錄檔判斷為工作中
  有agy主程式 = true
  await 時鐘.advance(6000)
  await 時鐘.settle()
  expect(await 看HUD文字()).toContain('Agy 工作中')

  // 任務寫入結束訊息 → 下一次檢查變回閒置、記下上次工作時間，並重讀一次額度
  const 先前額度讀取 = agy指令.filter(項 => 項 === 'usage').length
  任務紀錄 += '\nI1207 17:00:02.000000    6737 server.go:5144] Language server shutting down'
  任務修改時間 = 現在 + 2000
  await 時鐘.advance(3000)
  await 時鐘.settle()
  expect(await 看HUD文字()).not.toContain('工作中')
  expect(await 看agy狀態()).toBe('閒置 · 上次工作 12/7 17:00')
  expect(agy指令.filter(項 => 項 === 'usage').length).toBe(先前額度讀取 + 1)
})

test('沒登入：狀態列紅字標示、面板標題下方寫登入方法；codex exec 沒登入跳提示；登入後重新整理就清掉', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    if (e.name === 'LOCALAPPDATA') return { value: 'C:\\Users\\t\\AppData\\Local' }
    return { value: undefined }
  })
  const 時鐘 = mock.clock(on, { now: 現在 })
  on('fs.exists', () => ({ value: true }))
  on('fs.list', () => ({ value: [] as FsEntry[] }))
  on('fs.read', (_, e) => {
    if (e.path.endsWith('models_cache.json')) return { value: '{"models":[]}' }
    if (e.path.endsWith('settings.json')) return { value: '{}' }
    return { value: '' }
  })
  on('http.fetch', () => ({ value: { status: 404, ok: false, headers: {}, text: '' } }))
  const 提示紀錄: string[] = []
  on('ui.toast', (_, e) => {
    提示紀錄.push(String((e as { text?: string }).text ?? JSON.stringify(e)))
    return { value: undefined }
  })
  // 一開始兩家都沒登入；登入後改成查得到額度
  let 已登入 = false
  const agy指令紀錄: string[][] = []
  on('process.run', (_, e) => {
    const 回應 = (exitCode: number, stdout: string, stderr = '') => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })
    if (e.argv[0] === 'powershell.exe') {
      // codex-cli 0.179.0 實測：沒登入時錯誤回應的 id 寫在最後
      if (!已登入) return 回應(0, '{"id":1,"result":{}}\r\n{"error":{"code":-32600,"message":"codex account authentication required to read rate limits"},"id":2}\r\n')
      return Codex額度回應(33)
    }
    if (e.argv[0] === 'tasklist') return 行程清單回應(false)
    agy指令紀錄.push([...e.argv])
    if (e.argv[1] === 'usage') return 已登入 ? 回應(0, agy額度輸出) : 回應(1, '', 'not signed in; run `agy login` to sign in first')
    if (e.argv[1] === 'login') return 回應(已登入 ? 0 : 1, 已登入 ? 'Signed in as t@example.com (Google OAuth).' : '')
    if (e.argv[1] === 'models') return 回應(0, agy模型輸出)
    return 回應(0, '')
  })
  on('tool.call', () => ({ result: { stdout: 'Reading additional input from stdin. Close stdin to start the turn.\nError: Not logged in. Run `codex login` or set CODEX_API_KEY.', stderr: '', exitCode: 1 } }))

  mock.store(on, { language: 'zh' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'cli-panel', args: '' } as never)
  await 時鐘.settle()

  const 屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }
  const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 屬性 })
  expect(await 橫列.find({ type: 'Text', text: 'Codex 未登入' })).toBeDefined()
  expect(await 橫列.find({ type: 'Text', text: 'Agy 未登入' })).toBeDefined()
  await 橫列.unmount()
  const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /未登入：在終端機執行 codex login/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /未登入：在終端機執行 agy login/ })).toBeDefined()
  // 沒登入不算讀取失敗，也不跳「額度沒有更新」
  expect(await ui.find({ type: 'Text', text: /讀取失敗/ })).toBeUndefined()
  await ui.unmount()
  expect(agy指令紀錄.some(指令 => 指令[1] === 'login' && 指令[2] === '--status')).toBe(true)
  expect(提示紀錄.some(提示 => 提示.includes('額度沒有更新'))).toBe(false)

  // Claude 交辦的 codex exec 因沒登入而中止：跳提示
  await $.tool.call({ tool: 'PowerShell', command: 'codex exec --skip-git-repo-check "整理報表"' })
  expect(提示紀錄.some(提示 => 提示.includes('Codex 未登入，剛交辦的任務沒有執行'))).toBe(true)

  // 登入後按重新整理：查到額度，未登入的標示就清掉
  已登入 = true
  const 重整列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 屬性 })
  await 重整列.press({ key: 'cli-refresh' })
  await 時鐘.settle()
  await 重整列.unmount()
  const 登入後 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 屬性 })
  expect(await 登入後.find({ type: 'Text', text: /未登入/ })).toBeUndefined()
  await 登入後.unmount()
})

test('執行 agy -p 時自動顯示狀態列', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  // 開場偵測到 Codex 與 agy 都有裝，HUD 才會畫圖示
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('fs.exists', () => ({ value: true }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 現在 }))
  on('tool.call', () => ({ result: {} }))
  // 介面語言存成中文：測試裡的 PowerShell 是模擬的，自動偵測會失敗而改用英文
  mock.store(on, { language: 'zh' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const 屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }
  const 看狀態列 = async () => {
    const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 屬性 })
    const 圖 = await 橫列.find({ type: 'Svg' })
    await 橫列.unmount()
    return 圖
  }

  expect(await 看狀態列()).toBeUndefined()
  await $.tool.call({ tool: 'Bash', command: 'agy -p "整理這個資料夾"' })
  expect(await 看狀態列()).toBeDefined()
})

test('側邊面板關掉 Codex：不讀檔、HUD 不顯示；重新打開馬上讀', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    if (e.name === 'LOCALAPPDATA') return { value: 'C:\\Users\\t\\AppData\\Local' }
    return { value: undefined }
  })
  const 時鐘 = mock.clock(on, { now: 現在 })
  // 上次對話把 Codex 關掉了
  mock.store(on, { language: 'zh', enabledTools: { codex: false, agy: true } })
  on('fs.exists', () => ({ value: true }))
  const 路徑 = (原始: string) => 原始.replace(/\\/g, '/')
  on('fs.list', (_, e) => {
    if (路徑(e.path) === `${家}/sessions`) return { value: [{ name: '2026', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026`) return { value: [{ name: '12', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026/12`) return { value: [{ name: '07', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    return { value: [{ name: 'rollout-a.jsonl', kind: 'file', size: 紀錄.length, mtimeMs: 現在 - 5000 }] as FsEntry[] }
  })
  const Codex讀檔: string[] = []
  on('fs.read', (_, e) => {
    if (路徑(e.path).includes('/.codex/')) Codex讀檔.push(路徑(e.path))
    if (e.path.endsWith('config.toml')) return { value: 設定 }
    if (e.path.endsWith('models_cache.json')) return { value: 模型快取 }
    if (e.path.endsWith('settings.json')) return { value: '{"model":"Gemini 4 Neon (High)"}' }
    return { value: 紀錄 }
  })
  on('process.run', (_, e) => {
    if (e.argv[0] === 'powershell.exe') return Codex額度回應(33)
    const 輸出 = e.argv[1] === 'models' ? agy模型輸出 : agy額度輸出
    return { value: { exitCode: 0, stdout: 輸出, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const 橫列屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'cli-panel', args: '' } as never)
  await 時鐘.settle()
  await 時鐘.advance(3000)
  // Codex 關著：開場和每 3 秒的檢查都不碰 ~/.codex
  expect(Codex讀檔).toEqual([])

  // HUD 只剩 Agy 一個 LOGO
  const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 橫列屬性 })
  expect(await 橫列.findAll({ type: 'Svg' })).toHaveLength(1)
  await 橫列.unmount()

  // 側邊面板：Codex 只剩帶開關的小卡片
  let ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: '已關閉 · 不檢查也不顯示在 HUD' })).toBeDefined()
  expect(JSON.stringify(await ui.findAll({ type: 'Select' }))).toContain('codex-enabled')

  // 重新打開：馬上讀 Codex，重開面板後出現完整卡片
  await $.ui.select({ plugin: 'cli-panel', key: 'codex-enabled', value: 'on' })
  await 時鐘.settle()
  expect(Codex讀檔.some(檔 => 檔.endsWith('config.toml'))).toBe(true)
  await ui.unmount()
  ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: '已關閉 · 不檢查也不顯示在 HUD' })).toBeUndefined()
  expect((await ui.findAll({ type: 'Svg' })).filter(圖 => !JSON.stringify(圖).includes('"alt":"工作中"'))).toHaveLength(2)
  await ui.unmount()
})

test('Codex 長任務：開始標記被擠出尾段、修改時間停在建檔時間，仍判斷為工作中', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    if (e.name === 'LOCALAPPDATA') return { value: 'C:\\Users\\t\\AppData\\Local' }
    return { value: undefined }
  })
  const 時鐘 = mock.clock(on, { now: 現在 })
  on('fs.exists', () => ({ value: true }))
  const 路徑 = (原始: string) => 原始.replace(/\\/g, '/')
  // 08:50 建檔開始，修改時間一直停在 08:50；尾段只有 08:59:30 的工具呼叫與額度，沒有開始或結束標記
  // 5 小時額度用了 40%，09:00:02 重置
  let 檔頭 = '{"timestamp":"2026-12-07T08:50:00.000Z","type":"event_msg","payload":{"type":"task_started"}}\n'
  const 重置秒 = Date.parse('2026-12-07T09:00:02.000Z') / 1000
  let 尾段 =
    `{"timestamp":"2026-12-07T08:59:20.000Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":40.0,"window_minutes":300,"resets_at":${重置秒}}}}}\n` +
    '{"timestamp":"2026-12-07T08:59:30.000Z","type":"response_item","payload":{"type":"function_call"}}'
  let 大小 = 600000
  on('fs.list', (_, e) => {
    if (路徑(e.path) === `${家}/sessions`) return { value: [{ name: '2026', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026`) return { value: [{ name: '12', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026/12`) return { value: [{ name: '07', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    return { value: [{ name: 'rollout-a.jsonl', kind: 'file', size: 大小, mtimeMs: Date.parse('2026-12-07T08:50:00.000Z') }] as FsEntry[] }
  })
  on('fs.read', (_, e) => {
    if (e.path.endsWith('config.toml')) return { value: 設定 }
    if (e.path.endsWith('models_cache.json')) return { value: 模型快取 }
    if (e.path.endsWith('settings.json')) return { value: '{"model":"Gemini 4 Neon (High)"}' }
    return { value: e.offset === 0 ? 檔頭 : 尾段 }
  })
  on('process.run', (_, e) => {
    if (e.argv[0] === 'powershell.exe') return Codex額度回應(40, 300, 重置秒)
    if (e.argv[0] === 'tasklist') return 行程清單回應(true)
    const 輸出 = e.argv[1] === 'models' ? agy模型輸出 : agy額度輸出
    return { value: { exitCode: 0, stdout: 輸出, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const 橫列屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }
  const 看HUD文字 = async () => {
    const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 橫列屬性 })
    // 文字加上圖示的說明（額度寫在說明裡）
    const 文字 = JSON.stringify(await 橫列.findAll({ type: 'Text' })) + JSON.stringify(await 橫列.findAll({ type: 'Svg' })) + JSON.stringify(await 橫列.findAll({ type: 'Client' }))
    await 橫列.unmount()
    return 文字
  }

  // 介面語言存成中文：測試裡的 PowerShell 是模擬的，自動偵測會失敗而改用英文
  mock.store(on, { language: 'zh' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'cli-panel', args: '' } as never)
  await 時鐘.settle()
  // 從檔頭找到 08:50 開始；額度還沒重置
  const 工作中文字 = await 看HUD文字()
  expect(工作中文字).toContain('Codex 工作中')
  expect(工作中文字).toContain(`"開始時間":${Date.parse('2026-12-07T08:50:00.000Z')}`)
  expect(工作中文字).toContain('5 小時額度剩 60%')

  // 工作中過了一秒：秒數由計時元件自己跳，整列（文字、圖示、按鈕）完全不變，滑鼠底下的按鈕才不會閃
  await 時鐘.advance(1000)
  expect(await 看HUD文字()).toBe(工作中文字)

  // 剛開始交辦內容還沒寫進紀錄：近期任務先顯示讀取中，寫進去後下一次檢查補上
  const 看面板文字 = async () => {
    const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
    const 文字 = JSON.stringify(await ui.findAll({ type: 'Text' }))
    await ui.unmount()
    return 文字
  }
  expect(await 看面板文字()).toContain('（讀取交辦內容中…）')
  檔頭 += '{"timestamp":"2026-12-07T08:50:01.000Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"整理月報"}]}}\n'
  await 時鐘.advance(1000)
  expect(await 看面板文字()).toContain('整理月報')

  // 寫入結束標記、檔案變大 → 只讀新增的部分，下一次檢查變回閒置；重置時間過了，額度顯示恢復
  尾段 += '\n{"timestamp":"2026-12-07T09:00:02.000Z","type":"event_msg","payload":{"type":"task_complete"}}'
  大小 = 600200
  await 時鐘.advance(2000)
  const 閒置文字 = await 看HUD文字()
  expect(閒置文字).not.toContain('工作中')
  expect(閒置文字).toContain('GPT 6.2 Sol')
  expect(閒置文字).toContain('5 小時額度剩 100%')
})

test('Codex 子代理有回合在跑時，經過時間仍從主任務開始算，不在兩者之間跳', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    return { value: undefined }
  })
  const 時鐘 = mock.clock(on, { now: 現在 })
  on('fs.exists', () => ({ value: true }))
  const 路徑 = (原始: string) => 原始.replace(/\\/g, '/')
  // 主任務 08:50 開始還沒結束；子代理 08:58 開始一個回合還沒結束，檔案比主任務新
  const 主任務 = [
    '{"timestamp":"2026-12-07T08:50:00.000Z","type":"session_meta","payload":{"id":"main","source":"exec"}}',
    '{"timestamp":"2026-12-07T08:50:00.000Z","type":"event_msg","payload":{"type":"task_started"}}',
    '{"timestamp":"2026-12-07T08:50:01.000Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"# 任務：實作快取\\n細節"}]}}',
    '{"timestamp":"2026-12-07T08:55:00.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"AgentMessage","content":[{"type":"Text","text":"資料庫腳本完成，正在改計費"}]}}}',
    '{"timestamp":"2026-12-07T08:59:00.000Z","type":"response_item","payload":{"type":"function_call"}}',
  ].join('\n')
  // 更早一個已完成的主任務：08:00 建檔、08:05 結束
  const 舊任務 = [
    '{"timestamp":"2026-12-07T08:00:00.000Z","type":"event_msg","payload":{"type":"task_started"}}',
    '{"timestamp":"2026-12-07T08:00:01.000Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"修好登入頁"}]}}',
    '{"timestamp":"2026-12-07T08:02:00.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"CommandExecution","command":["git","status"]}}}',
    '{"timestamp":"2026-12-07T08:03:00.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"FileChange","changes":{"E:/app/login.ts":{"type":"update"}}}}}',
    '{"timestamp":"2026-12-07T08:04:59.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"AgentMessage","content":[{"type":"Text","text":"登入頁已修好"}]}}}',
    '{"timestamp":"2026-12-07T08:05:00.000Z","type":"event_msg","payload":{"type":"task_complete"}}',
  ].join('\n')
  const 子代理 = [
    '{"timestamp":"2026-12-07T08:51:00.000Z","type":"session_meta","payload":{"id":"sub","parent_thread_id":"main","source":{"subagent":{"other":"guardian"}}}}',
    '{"timestamp":"2026-12-07T08:58:00.000Z","type":"event_msg","payload":{"type":"task_started"}}',
  ].join('\n')
  on('fs.list', (_, e) => {
    if (路徑(e.path) === `${家}/sessions`) return { value: [{ name: '2026', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026`) return { value: [{ name: '12', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026/12`) return { value: [{ name: '07', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    return {
      value: [
        { name: 'rollout-main.jsonl', kind: 'file', size: 主任務.length, mtimeMs: Date.parse('2026-12-07T08:50:00.000Z') },
        { name: 'rollout-sub.jsonl', kind: 'file', size: 子代理.length, mtimeMs: Date.parse('2026-12-07T08:51:00.000Z') },
        { name: 'rollout-old.jsonl', kind: 'file', size: 舊任務.length, mtimeMs: Date.parse('2026-12-07T08:00:00.000Z') },
      ] as FsEntry[],
    }
  })
  on('fs.read', (_, e) => {
    if (e.path.endsWith('config.toml')) return { value: 設定 }
    if (e.path.endsWith('models_cache.json')) return { value: 模型快取 }
    if (e.path.endsWith('rollout-old.jsonl')) return { value: 舊任務 }
    return { value: e.path.endsWith('rollout-sub.jsonl') ? 子代理 : 主任務 }
  })
  let 有主程式 = true
  on('process.run', (_, e) => (e.argv[0] === 'tasklist' ? 行程清單回應(有主程式) : Codex額度回應(33)))
  // 點近期任務時：開啟任務紀錄面板、讀紀錄檔大小
  const 開啟: string[] = []
  on('ui.open', (_, e) => {
    開啟.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('fs.stat', () => ({ value: { kind: 'file', size: 舊任務.length, mtimeMs: 現在, isLink: false, version: 1 } }))
  const 橫列屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }

  // 介面語言存成中文：測試裡的 PowerShell 是模擬的，自動偵測會失敗而改用英文
  mock.store(on, { language: 'zh' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'cli-panel', args: '' } as never)
  await 時鐘.settle()
  const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 橫列屬性 })
  const 文字 = JSON.stringify(await 橫列.findAll({ type: 'Client' }))
  await 橫列.unmount()
  expect(文字).toContain('Codex 工作中')
  expect(文字).toContain(`"開始時間":${Date.parse('2026-12-07T08:50:00.000Z')}`)

  // 側邊面板的近期任務：只列主任務（新的在前），子代理不算
  const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  const 面板文字 = (await ui.findAll({ type: 'Text' })).map(節點 => JSON.stringify(節點)).join('\n')
  const 面板圖示 = JSON.stringify(await ui.findAll({ type: 'Svg' }))
  await ui.unmount()
  // 工作中那一筆：前面有轉圈圖示，下面多一行 Codex 最新的進度說明
  expect(面板圖示).toContain('animateTransform')
  expect(面板文字).toContain('最新：資料庫腳本完成，正在改計費')
  expect(面板文字.indexOf('最新：資料庫腳本完成')).toBeGreaterThan(面板文字.indexOf('任務：實作快取'))
  expect(面板文字).toContain('近期任務')
  expect(面板文字).toContain('任務：實作快取')
  expect(面板文字).toContain('修好登入頁')
  expect(面板文字).toContain('完成 · 用時 5 分 0 秒')
  expect(面板文字.indexOf('任務：實作快取')).toBeLessThan(面板文字.indexOf('修好登入頁'))

  // 點已完成的那一筆：開啟任務紀錄面板，列出交辦內容、進度說明、改過的檔案與指令數
  const 清單 = await $.ui.mount({ ...面板, surface: 'desktop' })
  await 清單.press({ key: `codex-recent-${家}/sessions/2026/12/07/rollout-old.jsonl` })
  await 時鐘.settle()
  await 清單.unmount()
  expect(開啟).toEqual(['cli-panel-task'])
  const 紀錄面板 = await $.ui.mount({ ...面板, requestId: 'cli-panel-task', surface: 'desktop' })
  const 紀錄文字 = JSON.stringify(await 紀錄面板.findAll({ type: 'Text' }))
  await 紀錄面板.unmount()
  expect(紀錄文字).toContain('修好登入頁')
  expect(紀錄文字).toContain('進度說明（1 則）')
  expect(紀錄文字).toContain('登入頁已修好')
  expect(紀錄文字).toContain('修改的檔案（1 個）')
  expect(紀錄文字).toContain('E:/app/login.ts')
  expect(紀錄文字).toContain('共執行 1 個指令')

  // Codex 被中途停止：紀錄檔沒有結束標記，但系統裡已經沒有 codex.exe → 幾秒內變回閒置，近期任務不再轉圈
  有主程式 = false
  await 時鐘.advance(6000)
  const 停止後橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 橫列屬性 })
  const 停止後文字 = JSON.stringify(await 停止後橫列.findAll({ type: 'Text' })) + JSON.stringify(await 停止後橫列.findAll({ type: 'Client' }))
  await 停止後橫列.unmount()
  expect(停止後文字).not.toContain('Codex 工作中')
  expect(停止後文字).toContain('GPT 6.2 Sol')
  const 停止後面板 = await $.ui.mount({ ...面板, surface: 'desktop' })
  const 停止後圖示 = JSON.stringify(await 停止後面板.findAll({ type: 'Svg' }))
  await 停止後面板.unmount()
  expect(停止後圖示).not.toContain('animateTransform')
})

test('Codex 額度向官方查，只採用比官方晚寫入的對話紀錄額度；開新對話時不查，查不到沿用上次', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    return { value: undefined }
  })
  const 時鐘 = mock.clock(on, { now: 現在 })
  on('fs.exists', () => ({ value: true }))
  const 路徑 = (原始: string) => 原始.replace(/\\/g, '/')
  // 對話紀錄裡的額度是舊的 34%，官方實際已用 37%
  const 舊紀錄 = '{"timestamp":"2026-12-06T01:35:00.000Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":34.0,"window_minutes":10080,"resets_at":1796891397}}}}'
  let 紀錄 = 舊紀錄
  on('fs.list', (_, e) => {
    if (路徑(e.path) === `${家}/sessions`) return { value: [{ name: '2026', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026`) return { value: [{ name: '12', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026/12`) return { value: [{ name: '07', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    return { value: [{ name: 'rollout-old.jsonl', kind: 'file', size: 紀錄.length, mtimeMs: 現在 - 1000 }] as FsEntry[] }
  })
  on('fs.read', (_, e) => {
    if (e.path.endsWith('config.toml')) return { value: 設定 }
    if (e.path.endsWith('models_cache.json')) return { value: 模型快取 }
    return { value: 紀錄 }
  })
  const 查詢腳本: string[] = []
  let 查詢失敗 = false
  on('process.run', (_, e) => {
    // 只記查 Codex 額度的 powershell；agy 的指令一律失敗
    if (e.argv[0] !== 'powershell.exe') return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    查詢腳本.push(e.init?.stdin ?? '')
    if (查詢失敗) return { value: { exitCode: 1, stdout: '', stderr: 'boom', isStdoutTruncated: false, isStderrTruncated: false } }
    return Codex額度回應(37)
  })
  const 提示: string[] = []
  on('ui.toast', (_, e) => {
    提示.push(String((e as { text?: string }).text ?? JSON.stringify(e)))
    return { value: undefined }
  })
  const 橫列屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }
  const 看HUD文字 = async () => {
    const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 橫列屬性 })
    const 文字 = JSON.stringify(await 橫列.findAll({ type: 'Svg' }))
    await 橫列.unmount()
    return 文字
  }

  // 開新對話只讀檔，不查額度
  // 介面語言存成中文：測試裡的 PowerShell 是模擬的，自動偵測會失敗而改用英文
  mock.store(on, { language: 'zh' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(查詢腳本).toHaveLength(0)

  // 打開狀態列：查一次，顯示官方的 63%，不是紀錄裡的 66%
  await $.command.run({ command: 'cli-panel', args: '' } as never)
  await 時鐘.settle()
  expect(查詢腳本).toHaveLength(1)
  expect(查詢腳本[0]).toContain('account/rateLimits/read')
  expect(await 看HUD文字()).toContain('每週額度剩 63%')

  // 平常每 3 秒的檢查不查額度
  await 時鐘.advance(6000)
  expect(查詢腳本).toHaveLength(1)

  // Codex 工作中寫入比官方查詢晚的額度紀錄：不再查官方，下一次檢查就換成紀錄裡的已用 45%
  紀錄 =
    舊紀錄 +
    '\n{"timestamp":"2026-12-07T09:00:10.000Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":45.0,"window_minutes":10080,"resets_at":1899999999}}}}'
  await 時鐘.advance(9000)
  expect(查詢腳本).toHaveLength(1)
  expect(await 看HUD文字()).toContain('每週額度剩 55%')

  // 按重新整理但查不到：跳提示，額度沿用上次的
  查詢失敗 = true
  const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  await ui.press({ key: 'pane-refresh' })
  await 時鐘.settle()
  await ui.unmount()
  expect(查詢腳本).toHaveLength(2)
  expect(提示.some(項 => 項.startsWith('Codex 額度沒有更新'))).toBe(true)
  expect(await 看HUD文字()).toContain('每週額度剩 55%')
})

test('模型清單讀不到：設定檔的模型與額度照樣顯示，錯誤訊息不會被平常的檢查清掉', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    return { value: undefined }
  })
  const 時鐘 = mock.clock(on, { now: 現在 })
  // 只看 Codex
  mock.store(on, { language: 'zh', enabledTools: { codex: true, agy: false } })
  on('fs.exists', () => ({ value: true }))
  const 路徑 = (原始: string) => 原始.replace(/\\/g, '/')
  const 閒置紀錄 = '{"timestamp":"2026-12-06T01:35:00.000Z","type":"event_msg","payload":{"type":"token_count"}}'
  on('fs.list', (_, e) => {
    if (路徑(e.path) === `${家}/sessions`) return { value: [{ name: '2026', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026`) return { value: [{ name: '12', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026/12`) return { value: [{ name: '07', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    return { value: [{ name: 'rollout-old.jsonl', kind: 'file', size: 閒置紀錄.length, mtimeMs: 現在 - 1000 }] as FsEntry[] }
  })
  on('fs.read', (_, e) => {
    if (e.path.endsWith('config.toml')) return { value: 設定 }
    // 模型清單檔壞掉
    if (e.path.endsWith('models_cache.json')) return { value: '不是 JSON' }
    return { value: 閒置紀錄 }
  })
  on('process.run', () => Codex額度回應(37))
  const 橫列屬性 = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} }

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'cli-panel', args: '' } as never)
  await 時鐘.settle()
  // 平常每 3 秒的檢查跑過兩次
  await 時鐘.advance(6000)

  // 模型清單讀不到，設定檔的模型與官方的額度不受影響
  const 橫列 = await $.ui.mount({ plugin: 'cli-panel', component: 'AbovePrompt', surface: 'desktop', props: 橫列屬性 })
  const HUD = JSON.stringify(await 橫列.findAll({ type: 'Text' })) + JSON.stringify(await 橫列.findAll({ type: 'Svg' }))
  await 橫列.unmount()
  expect(HUD).toContain('GPT 6.2 Sol')
  expect(HUD).toContain('每週額度剩 63%')

  // 錯誤訊息還留在面板上
  const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /讀取失敗：讀不到模型清單/ })).toBeDefined()
  await ui.unmount()
})

test('版本：Codex 有新版時顯示更新按鈕，按下用 npm 更新後顯示已是最新；agy 只顯示版本', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cli-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    if (e.name === 'USERPROFILE') return { value: 'C:\\Users\\t' }
    if (e.name === 'APPDATA') return { value: 'C:\\Users\\t\\AppData\\Roaming' }
    return { value: undefined }
  })
  const 時鐘 = mock.clock(on, { now: 現在 })
  // cli-panel 從 GitHub 安裝（公司電腦的情況）：外掛資料夾不是 git 資料夾
  on('fs.exists', (_, e) => ({ value: !e.path.endsWith('.git') }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '1234' } }))
  const 路徑 = (原始: string) => 原始.replace(/\\/g, '/')
  // 閒置：紀錄裡沒有開始標記
  const 閒置紀錄 = '{"timestamp":"2026-12-07T08:00:00.000Z","type":"event_msg","payload":{"type":"token_count"}}'
  on('fs.list', (_, e) => {
    if (路徑(e.path) === `${家}/sessions`) return { value: [{ name: '2026', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026`) return { value: [{ name: '12', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    if (路徑(e.path) === `${家}/sessions/2026/12`) return { value: [{ name: '07', kind: 'dir', size: 0, mtimeMs: 0 }] as FsEntry[] }
    return { value: [{ name: 'rollout-old.jsonl', kind: 'file', size: 閒置紀錄.length, mtimeMs: 現在 - 1000 }] as FsEntry[] }
  })
  // npm 更新成功後，package.json 的版本變成新版
  let 已安裝 = '0.174.0'
  const 讀過的路徑: string[] = []
  on('fs.read', (_, e) => {
    讀過的路徑.push(路徑(e.path))
    if (e.path.endsWith('config.toml')) return { value: 設定 }
    if (e.path.endsWith('models_cache.json')) return { value: 模型快取 }
    if (e.path.endsWith('package.json')) return { value: `{"name":"@openai/codex","version":"${已安裝}"}` }
    if (e.path.endsWith('plugin.json')) return { value: `{"name":"cli-panel","version":"${面板已安裝}"}` }
    if (e.path.endsWith('settings.json')) return { value: '{"model":"Gemini 4 Neon (High)"}' }
    return { value: 閒置紀錄 }
  })
  const 查詢網址: string[] = []
  on('http.fetch', (_, e) => {
    查詢網址.push(e.url)
    if (e.url.includes('github')) return { value: { status: 200, ok: true, headers: {}, text: '{"name":"cli-panel","version":"0.13.0"}' } }
    return { value: { status: 200, ok: true, headers: {}, text: '{"name":"@openai/codex","version":"0.175.0"}' } }
  })
  // cli-panel 自己：新版裝在另一個資料夾，重新載入前 plugin.json 還是舊版
  const 面板已安裝 = '0.12.3'
  const git指令: string[][] = []
  const 外掛更新: { 腳本: string; 環境: Record<string, string> }[] = []
  const 更新腳本: string[] = []
  on('process.run', (_, e) => {
    if (e.argv[0] === 'git') {
      git指令.push([...e.argv])
      return { value: { exitCode: 0, stdout: 'Fast-forward', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    const 輸入 = String(e.init?.stdin ?? '')
    if (e.argv[0] === 'powershell.exe' && 輸入.includes('plugin update cli-panel@local-mods')) {
      外掛更新.push({ 腳本: 輸入, 環境: { ...(e.init?.env ?? {}) } })
      return { value: { exitCode: 0, stdout: 'updated', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (e.argv[0] === 'powershell.exe' && 輸入.includes('npm.cmd install')) {
      更新腳本.push(輸入)
      已安裝 = '0.175.0'
      return { value: { exitCode: 0, stdout: 'changed 1 package', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (e.argv[0] === 'powershell.exe') return Codex額度回應(33)
    let 輸出 = agy額度輸出
    if (e.argv[1] === 'models') 輸出 = agy模型輸出
    if (e.argv[1] === '--version') 輸出 = '1.5.28\r\n'
    return { value: { exitCode: 0, stdout: 輸出, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const 提示: string[] = []
  on('ui.toast', (_, e) => {
    提示.push(String((e as { text?: string }).text ?? ''))
    return { value: undefined }
  })
  const 看面板 = async () => {
    const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
    const 文字 = JSON.stringify(await ui.findAll({ type: 'Text' }))
    const 按鈕 = JSON.stringify(await ui.findAll({ type: 'Button' }))
    await ui.unmount()
    return { 文字, 按鈕 }
  }

  // 介面語言存成中文：測試裡的 PowerShell 是模擬的，自動偵測會失敗而改用英文
  mock.store(on, { language: 'zh' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'cli-panel', args: '' } as never)
  await 時鐘.settle()
  // 版本從 npm 安裝資料夾讀，最新版向 npm 註冊表查
  expect(讀過的路徑).toContain('C:/Users/t/AppData/Roaming/npm/node_modules/@openai/codex/package.json')
  expect(查詢網址).toContain('https://registry.npmjs.org/@openai/codex/latest')
  let 畫面 = await 看面板()
  expect(畫面.文字).toContain('Codex 版本 0.174.0')
  expect(畫面.文字).toContain(' · 有新版 0.175.0')
  expect(畫面.按鈕).toContain('codex-update')
  expect(畫面.文字).toContain('Antigravity 版本 1.5.28 · 會自動在背景更新')

  // 按更新：跑 npm.cmd install -g @openai/codex@latest（避開會被執行原則擋下的 npm.ps1），完成後重讀版本
  const ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  await ui.press({ key: 'codex-update' })
  await 時鐘.settle()
  await ui.unmount()
  expect(更新腳本).toHaveLength(1)
  expect(更新腳本[0]).toContain('npm.cmd install -g @openai/codex@latest')
  // npm 沒跑起來（結束代碼是空的）要當失敗，不能誤報已更新
  expect(更新腳本[0]).toContain('if ($null -eq $LASTEXITCODE) { exit 1 }')
  expect(提示).toContain('Codex 已更新到 0.175.0')
  畫面 = await 看面板()
  expect(畫面.文字).toContain('Codex 版本 0.175.0')
  expect(畫面.文字).toContain(' · 已是最新')
  expect(畫面.按鈕.includes('codex-update')).toBe(false)

  // cli-panel 自己：最上方左邊顯示版本，GitHub 有新版時出現更新按鈕
  expect(查詢網址).toContain('https://raw.githubusercontent.com/duke7788/cli-panel/main/.claude-plugin/plugin.json')
  expect(畫面.文字).toContain('cli-panel 0.12.3')
  expect(畫面.文字).toContain(' · 有新版 0.13.0')
  expect(畫面.按鈕).toContain('panel-update')

  // 按更新：不是 git 資料夾就不跑 git，用目前的 Claude 程式（CLAUDE_PID）更新 marketplace 與外掛，完成後提示要 /reload-plugins，按鈕消失
  const 面板ui = await $.ui.mount({ ...面板, surface: 'desktop' })
  await 面板ui.press({ key: 'panel-update' })
  await 時鐘.settle()
  await 面板ui.unmount()
  expect(git指令).toHaveLength(0)
  expect(外掛更新).toHaveLength(1)
  expect(外掛更新[0].環境.CLAUDE_PID).toBe('1234')
  expect(外掛更新[0].腳本).toContain('Get-Process -Id $env:CLAUDE_PID')
  expect(外掛更新[0].腳本).toContain('& $claude plugin marketplace update local-mods')
  expect(外掛更新[0].腳本).toContain('if ($null -eq $LASTEXITCODE) { exit 1 }')
  expect(外掛更新[0].腳本.includes('.ps1')).toBe(false)
  // 腳本經標準輸入送給 PowerShell，中文系統可能用 Big5 讀，腳本裡不能有中文
  expect(/[　-鿿＀-￯]/.test(外掛更新[0].腳本)).toBe(false)
  expect(提示).toContain('cli-panel 已更新到 0.13.0，執行 /reload-plugins 或開新對話後套用')
  畫面 = await 看面板()
  expect(畫面.文字).toContain('cli-panel 0.13.0')
  expect(畫面.按鈕.includes('panel-update')).toBe(false)
})
