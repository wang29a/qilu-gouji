import { Check, Palette } from 'lucide-react';
import { createContext, useContext, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

const scenes = { minghu: '明湖春晓', taishan: '泰山月夜', laoshan: '崂山听涛', autumn: '泰山秋色', snow: '泉城初雪' };
type Scene = keyof typeof scenes;
export type TableSurfaceMode = 'water' | 'lacquer';
export type PaperMode = 'xuan' | 'scene';
export type EditionMode = 'classic' | 'renew';

const surfaces: Record<TableSurfaceMode, string> = { water: '临水', lacquer: '漆案' };
const papers: Record<PaperMode, string> = { xuan: '素笺', scene: '随景' };
const editions: Record<EditionMode, string> = { classic: '经典', renew: '焕新' };

const Theme = createContext({
  scene: 'minghu' as Scene,
  choose: (_s: Scene) => {},
  surface: 'water' as TableSurfaceMode,
  setSurface: (_m: TableSurfaceMode) => {},
  paper: 'xuan' as PaperMode,
  setPaper: (_p: PaperMode) => {},
  edition: 'classic' as EditionMode,
  setEdition: (_e: EditionMode) => {},
  simple: false,
  simplify: (_v: boolean) => {},
  ledger: false,
  setLedger: (_v: boolean) => {},
});

export function useAppearance() {
  return useContext(Theme);
}

export function useEdition() {
  const { edition, setEdition } = useContext(Theme);
  return { edition, setEdition };
}

export function useLedger() {
  const { ledger, setLedger } = useContext(Theme);
  return { ledger, setLedger };
}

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
  const { simple } = useContext(Theme);
  return permitted && !simple;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [scene, choose] = useState<Scene>(() => {
    const saved = localStorage.getItem('gouji_scene');
    if (saved && Object.hasOwn(scenes, saved)) return saved as Scene;
    return localStorage.getItem('gouji_theme') === 'night' ? 'taishan' : 'minghu';
  });
  const [surface, setSurface] = useState<TableSurfaceMode>(() => {
    const saved = localStorage.getItem('gouji_surface');
    return saved === 'lacquer' ? 'lacquer' : 'water';
  });
  const [paper, setPaper] = useState<PaperMode>(() => {
    const saved = localStorage.getItem('gouji_paper');
    return saved === 'scene' ? 'scene' : 'xuan';
  });
  const [edition, setEditionState] = useState<EditionMode>(() => {
    const pathname = typeof location !== 'undefined' ? (location.pathname ?? '') : '';
    const search = typeof location !== 'undefined' ? (location.search ?? '') : '';
    if (pathname.endsWith('/experimental.html')) return 'renew';
    const q = new URLSearchParams(search).get('edition');
    if (q === 'renew' || q === 'classic') return q;
    if (pathname.endsWith('/large.html')) return 'classic';
    return localStorage.getItem('gouji_edition') === 'renew' ? 'renew' : 'classic';
  });
  const chooseEdition = (next: EditionMode) => {
    localStorage.setItem('gouji_edition', next);
    const pathname = typeof location !== 'undefined' ? (location.pathname ?? '') : '';
    if (pathname.endsWith('/experimental.html') && next === 'classic') {
      location.assign(location.search ? `/large.html${location.search}${location.hash}` : '/');
      return;
    }
    setEditionState(next);
  };
  const [simple, simplify] = useState(() => localStorage.getItem('gouji_simple') === '1');
  const [ledger, setLedger] = useState(() => {
    if (typeof location !== 'undefined') {
      const q = new URLSearchParams(location.search);
      if (q.get('ledger') === '0') return false;
      if (q.get('ledger') === '1' || q.get('debug') === '1') return true;
    }
    return localStorage.getItem('gouji_ledger') === '1';
  });

  useLayoutEffect(() => {
    const day = scene !== 'taishan';
    const root = document.documentElement;
    root.dataset.theme = day ? 'day' : 'night';
    root.dataset.scene = scene;
    root.dataset.surface = surface;
    root.dataset.paper = paper;
    root.dataset.edition = edition;
    root.dataset.simple = String(simple);
    localStorage.setItem('gouji_theme', root.dataset.theme);
    localStorage.setItem('gouji_scene', scene);
    localStorage.setItem('gouji_surface', surface);
    localStorage.setItem('gouji_paper', paper);
    localStorage.setItem('gouji_simple', simple ? '1' : '0');
    if (ledger) {
      root.dataset.ledger = 'true';
      localStorage.setItem('gouji_ledger', '1');
    } else {
      delete root.dataset.ledger;
      if (typeof localStorage.removeItem === 'function') localStorage.removeItem('gouji_ledger');
      else localStorage.setItem('gouji_ledger', '0');
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', day ? '#EFE7D4' : '#0B2A2B');
  }, [scene, surface, paper, edition, simple, ledger]);

  return (
    <Theme.Provider value={{ scene, choose, surface, setSurface, paper, setPaper, edition, setEdition: chooseEdition, simple, simplify, ledger, setLedger }}>
      {children}
    </Theme.Provider>
  );
}

export function SceneInscription() {
  const { scene } = useContext(Theme);
  return <aside className="scene-inscription" aria-hidden="true">{scenes[scene]}<small>齐鲁</small></aside>;
}

export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const { scene, choose, surface, setSurface, paper, setPaper, edition, setEdition, simple, simplify, ledger, setLedger } = useContext(Theme);
  const id = useId();
  const secretTap = useRef({ count: 0, lastAt: 0 });
  const onSecretTap = () => {
    const now = Date.now();
    const next = now - secretTap.current.lastAt < 1800 ? secretTap.current.count + 1 : 1;
    if (next >= 5) {
      secretTap.current = { count: 0, lastAt: 0 };
      setLedger(!ledger);
    } else {
      secretTap.current = { count: next, lastAt: now };
    }
  };
  return <>
    <button type="button" className={compact ? 'theme-icon' : 'utility theme-switch'}
      title="场景与动效" aria-label="场景与动效" popoverTarget={id}>
      <Palette size={compact ? 16 : 18} aria-hidden />
      {!compact && <span>场景</span>}
    </button>
    <div className="scene-menu" id={id} popover="auto" role="group" aria-label="场景与动效">
      <strong onClick={onSecretTap}>齐鲁风光</strong>
      {(Object.keys(scenes) as Scene[]).map(s =>
        <button type="button" key={s} onClick={() => choose(s)} aria-pressed={scene === s}>
          <img src={'/' + s + '.webp'} alt="" loading="lazy" decoding="async" />{scenes[s]}{s === scene && <Check size={17} />}
        </button>)}
      <div role="group" aria-label="界面版本">
        <span>版本</span>
        {(Object.keys(editions) as EditionMode[]).map(mode =>
          <button type="button" key={mode} aria-pressed={edition === mode} onClick={() => setEdition(mode)}>
            {editions[mode]}
          </button>)}
      </div>
      <div role="group" aria-label="牌桌案面">
        <span>牌桌</span>
        {(Object.keys(surfaces) as TableSurfaceMode[]).map(mode =>
          <button type="button" key={mode} aria-pressed={surface === mode} onClick={() => setSurface(mode)}>
            {surfaces[mode]}
          </button>)}
      </div>
      <div role="group" aria-label="册页底色">
        <span>册页</span>
        {(Object.keys(papers) as PaperMode[]).map(mode =>
          <button type="button" key={mode} aria-pressed={paper === mode} onClick={() => setPaper(mode)}>
            {papers[mode]}
          </button>)}
      </div>
      <div role="group" aria-label="动效模式">
        <span>动效</span>
        {['完整', '简洁'].map((mode, i) =>
          <button type="button" key={mode} aria-pressed={simple === !!i} onClick={() => simplify(!!i)}>{mode}</button>)}
      </div>
      {ledger && (
        <div role="group" aria-label="牌记调试">
          <span>牌记</span>
          {(['关闭', '开启'] as const).map((mode, i) =>
            <button type="button" key={mode} aria-pressed={ledger === !!i} onClick={() => setLedger(!!i)}>{mode}</button>)}
        </div>
      )}
      <small>临水通透显山水，漆案承牌更有案感；素笺统一宣纸册页，随景昼素夜漆。<br />简洁模式关闭飞牌、笔触和景物动画。</small>
    </div>
  </>;
}
