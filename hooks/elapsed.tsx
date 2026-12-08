import type { ClientModule } from 'claude-code'

// 工作中經過時間：在桌面版那一端每秒自己更新，mod 不用每秒重畫整列
// （整列每秒重畫時，滑鼠底下的按鈕會被換掉，看起來一直閃）
export type 經過時間屬性 = { 前綴: string; 開始時間: number; 字級: 'footnote' | 'caption'; 暗色: boolean }

// 1:23，超過一小時 1:02:03
export function 經過時間文字(秒數: number): string {
  const 時 = Math.floor(秒數 / 3600)
  const 分 = Math.floor((秒數 % 3600) / 60)
  const 秒 = String(秒數 % 60).padStart(2, '0')
  if (時 > 0) return `${時}:${String(分).padStart(2, '0')}:${秒}`
  return `${分}:${秒}`
}

const 經過時間: ClientModule<經過時間屬性, number> = (屬性, 畫面) => {
  const { Text } = 畫面.elements

  // 第一次畫時記下現在時間並啟動每秒計時；之後每秒由計時器更新時間、重畫這一小塊
  if (畫面.state === undefined) {
    畫面.setState(Date.now())
    畫面.every(1000, () => 畫面.setState(Date.now()))
  }

  const 現在 = 畫面.state ?? Date.now()
  const 秒數 = Math.max(0, Math.floor((現在 - 屬性.開始時間) / 1000))
  return (
    <Text size={屬性.字級} dimColor={屬性.暗色} wrap="truncate">
      {`${屬性.前綴} ${經過時間文字(秒數)}`}
    </Text>
  )
}

export default 經過時間
