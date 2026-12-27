import type { ReplayView } from '@gouji/shared';
import { analyzeMatch, type AnalysisMessage } from './matchAnalysis.js';

const send = (data: AnalysisMessage) => self.postMessage(data);
self.onmessage = ({ data }: MessageEvent<ReplayView>) => {
  try {
    send({ report: analyzeMatch(data, progress => send({ progress })) });
  } catch {
    send({ error: '无法完整还原此局，仍可查看原牌谱。' });
  }
};
