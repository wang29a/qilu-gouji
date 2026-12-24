import { Check, Palette } from 'lucide-react';
import { createContext, useContext, useId, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

const scenes = { minghu: '明湖春晓', taishan: '泰山月夜', laoshan: '崂山听涛', autumn: '泰山秋色', snow: '泉城初雪' };
type Scene = keyof typeof scenes;
const Theme = createContext({
  scene: 'minghu' as Scene, choose: (_s: Scene) => {}, simple: false, simplify: (_v: boolean) => {},
});
function observeMotion(notify: () => void) {
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  system.addEventListener('change', notify);
  document.addEventListener('visibilitychange', notify);
  return () => {
    system.removeEventListener('change', notify);
    document.removeEventListener('visibilitychange', notify);
  };
}
function allowMotion() {
  return !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches;
}
export function useMotion() {
  const permitted = useSyncExternalStore(observeMotion, allowMotion);
  const { simple } = useContext(Theme); return permitted && !simple;
}
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [scene, choose] = useState<Scene>(() => {
    const saved = localStorage.getItem('gouji_scene');
    if (saved && Object.hasOwn(scenes, saved)) return saved as Scene;
    return localStorage.getItem('gouji_theme') === 'night' ? 'taishan' : 'minghu';
  });
  const [simple, simplify] = useState(() => localStorage.getItem('gouji_simple') === '1');
  useLayoutEffect(() => {
    const day = scene !== 'taishan';
    const root = document.documentElement;
    root.dataset.theme = day ? 'day' : 'night';
    root.dataset.scene = scene;
    root.dataset.simple = String(simple);
    localStorage.setItem('gouji_theme', root.dataset.theme);
    localStorage.setItem('gouji_scene', scene);
    localStorage.setItem('gouji_simple', simple ? '1' : '0');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', day ? '#e5f4ed' : '#062628');
  }, [scene, simple]);
  return <Theme.Provider value={{ scene, choose, simple, simplify }}>{children}</Theme.Provider>;
}

export function SceneInscription() {
  const { scene } = useContext(Theme);
  return <aside className="scene-inscription" aria-hidden="true">{scenes[scene]}<small>齐鲁</small></aside>;
}

export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const { scene, choose, simple, simplify } = useContext(Theme);
  const id = useId();
  return <>
    <button type="button" className={compact ? 'theme-icon' : 'utility theme-switch'}
      title="场景与动效" aria-label="场景与动效" popoverTarget={id}>
      <Palette size={compact ? 16 : 18} aria-hidden />
      {!compact && <span>场景</span>}
    </button>
    <div className="scene-menu" id={id} popover="auto" role="group" aria-label="场景与动效">
      <strong>齐鲁风光</strong>
      {(Object.keys(scenes) as Scene[]).map(s =>
        <button type="button" key={s} onClick={() => choose(s)} aria-pressed={scene === s}>
          <img src={'/'+s+'.webp'} alt="" loading="lazy" />{scenes[s]}{s === scene && <Check size={17}/>}
        </button>)}
      <div>动效{['完整','简洁'].map((mode,i) =>
        <button type="button" key={mode} aria-pressed={simple === !!i} onClick={() => simplify(!!i)}>{mode}</button>)}</div>
      <small>简洁模式关闭飞牌、笔触和景物动画。<br/>同时遵循系统减少动态效果设置。</small>
    </div>
  </>;
}
