// The index is persisted in native saves. Keep the order when renaming a scene.
export const sceneIds = ['minghu', 'taishan', 'laoshan', 'autumn', 'snow'] as const;
export type Scene = typeof sceneIds[number];
export const sceneNames: Record<Scene, string> = {
  minghu: '明湖春晓', taishan: '泰山月夜', laoshan: '崂山听涛', autumn: '泰山秋色', snow: '泉城初雪',
};
export const sceneTitles = sceneIds.map(id => sceneNames[id]);
export const isNightScene = (id: Scene) => id === 'taishan';

export const paperNames = { scene: '随景', xuan: '素笺', ink: '夜色' } as const;
export type PaperMode = keyof typeof paperNames;
export const paperModes = Object.keys(paperNames) as PaperMode[];
export function paperTone(scene: Scene, mode: PaperMode) {
  return mode === 'scene' ? (isNightScene(scene) ? 'ink' : 'xuan') : mode;
}
