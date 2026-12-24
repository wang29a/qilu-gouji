import { MoonStar, Sun } from 'lucide-react';
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';

const storageKey = 'gouji_theme';
const Theme = createContext({ day: true, toggle: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [day, setDay] = useState(() => localStorage.getItem(storageKey) !== 'night');
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = day ? 'day' : 'night';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', day ? '#e5f4ed' : '#062628');
  }, [day]);

  function toggle() {
    localStorage.setItem(storageKey, day ? 'night' : 'day');
    setDay(!day);
  }
  return <Theme.Provider value={{ day, toggle }}>{children}</Theme.Provider>;
}

export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const { day, toggle } = useContext(Theme);
  const label = day ? '切换到泰山月夜' : '切换到明湖春晓';
  const Icon = day ? MoonStar : Sun;
  return (
    <button type="button" className={compact ? 'theme-icon' : 'utility theme-switch'}
      title={label} aria-label={label} onClick={toggle}>
      <Icon size={compact ? 16 : 18} aria-hidden />
      {!compact && <span>{day ? '夜景' : '日景'}</span>}
    </button>
  );
}
