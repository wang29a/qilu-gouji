import { existsSync } from 'node:fs';

// Optional local artwork for the Mac preview only. Public builds credit tools by name.
const icons = ['tool-openai-day.png', 'tool-openai-night.png', 'tool-gemini.png', 'tool-antigravity.png'];
export const previewIcons =
  process.env.QILU_PREVIEW === '1' && icons.every(file => existsSync(new URL('./art/tools/' + file, import.meta.url)))
    ? icons
    : [];
