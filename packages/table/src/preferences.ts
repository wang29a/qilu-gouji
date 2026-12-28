// Both clients read the same defaults, including profiles predating settings.
export const tableOptions = [
  { key: 'smartFollow', label: '智能跟牌', hint: '跟牌时点一张，自动选齐同点数的牌' },
  { key: 'confirmPlay', label: '出牌二次确认', hint: '点击出牌或使用快捷键后，再确认一次' },
  { key: 'openingDeal', label: '开局发牌动画', hint: '关闭后直接显示手牌，不影响出牌动效' },
  { key: 'enterPlay', label: '出牌快捷键', hint: '关闭后只能点击按钮出牌' },
] as const;
export const shortcuts = [
  ['hint', '提示', 'h'], ['gouji', '选够级牌', 'g'], ['undo', '撤销选牌', 'z'],
  ['history', '牌局记录', 'm'], ['pass', '过牌', 'p'], ['play', '出牌', 'enter'],
] as const;
export const channels = [['music','音乐'], ['voice','语音'], ['effects','音效']] as const;
export const frameRates = [30,60,120,0];
export const animationRates = [0.75,1,1.5,2];
export const windowSizes = [[1024,640],[1220,740],[1440,900],[1920,1080]];
export type Binding = typeof shortcuts[number][0];
export type Channel = typeof channels[number][0];
export type TableOption = typeof tableOptions[number]['key'];
export type TablePreferences = Record<TableOption, boolean> & {
  animationRate: number;
  fps: number;
  vsync: boolean;
  fullscreen: boolean;
  resolution: number;
  volume: Record<Channel,number>;
  keys: Record<Binding,string>;
};
export const keyLabel = (value: string) => value === 'enter' ? 'Enter' : value.toUpperCase();
export const validKey = (value: string) => /^(?:[a-z0-9]|enter)$/.test(value);
export function tablePreferences(value?: unknown): TablePreferences {
  const saved = value && typeof value === 'object' ? value as Partial<TablePreferences> : {};
  const keys = {} as TablePreferences['keys'];
  const used = new Set<string>();
  for (const [id,,fallback] of shortcuts) {
    const key = saved.keys?.[id] ?? fallback;
    if (typeof key !== 'string' || !validKey(key) || used.has(key)) {
      for (const [action,,def] of shortcuts) keys[action] = def;
      break;
    }
    keys[id] = key;
    used.add(key);
  }
  const volume = {} as TablePreferences['volume'];
  for (const [id] of channels) {
    const n = saved.volume?.[id];
    volume[id] = typeof n === 'number' && Number.isFinite(n) ? Math.max(0,Math.min(100,Math.round(n))) : 100;
  }
  return {
    smartFollow: saved.smartFollow !== false,
    enterPlay: saved.enterPlay !== false,
    openingDeal: saved.openingDeal !== false,
    confirmPlay: saved.confirmPlay === true,
    animationRate: animationRates.find(v => v === saved.animationRate) ?? 1,
    fps: frameRates.find(v => v === saved.fps) ?? 60,
    fullscreen: saved.fullscreen === true,
    vsync: saved.vsync !== false,
    resolution: typeof saved.resolution === 'number' && windowSizes[saved.resolution] ? saved.resolution : 1,
    volume, keys,
  };
}
