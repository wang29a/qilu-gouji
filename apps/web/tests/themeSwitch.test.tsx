import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ThemeSwitch } from '../src/components/ThemeSwitch.js';

function stubStorage(values: Record<string, string | null> = {}) {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values[key] ?? null,
    setItem: vi.fn(),
    removeItem: vi.fn(),
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('ThemeSwitch 双方案切换', () => {
  it('默认选中临水牌桌、素笺册页与完整动效', () => {
    stubStorage();
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <ThemeSwitch />
      </ThemeProvider>
    );
    expect(html).toContain('aria-label="牌桌案面"');
    expect(html).toContain('aria-label="册页底色"');
    expect(html).not.toContain('牌记');
    expect(html).toMatch(/aria-pressed="true"[^>]*>临水</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>漆案</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>素笺</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>随景</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>完整</);
  });

  it('从本机存储恢复漆案、随景与简洁动效状态', () => {
    stubStorage({
      gouji_scene: 'taishan',
      gouji_surface: 'lacquer',
      gouji_paper: 'scene',
      gouji_simple: '1',
      gouji_ledger: '1',
    });
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <ThemeSwitch compact />
      </ThemeProvider>
    );
    expect(html).toMatch(/aria-pressed="true"[^>]*>漆案</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>临水</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>随景</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>素笺</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>简洁</);
    expect(html).toContain('aria-label="牌记调试"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>开启</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>关闭</);
  });
});
