import { RANK_LABELS, type ReplayView } from '@gouji/shared';
import { useEffect, useState } from 'react';
import type { AnalysisMessage, Line, MatchAnalysis } from './matchAnalysis.js';
import { relation } from './review.js';
import './alliance.css';

function Result({ line, title, advised, names, viewer, other }: {
  line: Line; title: string; advised: boolean; names: string[]; viewer: number; other: Line;
}) {
  const members = [...line.ranks].sort((a,b) => (a.seat - viewer + 6) % 6 - (b.seat - viewer + 6) % 6);
  return <section className="alliance-line">
    <small>{title}{advised && <b>大师选择</b>}</small>
    <strong>{line.sequence[0].text}</strong>
    <div className="alliance-result" data-win={line.win}>
      <b>{line.win ? '推演胜' : '推演负'}</b>
      <span>名次和 {line.rankSum}</span>
      <span>净贡 {line.net > 0 ? '+' : ''}{line.net}</span>
    </div>
    {members.map(p => <div key={p.seat} className="alliance-place">
      <span title={names[p.seat]}>{names[p.seat]}</span>
      <b data-better={other.ranks.some(r => r.seat === p.seat && r.rank > p.rank)}>
        {p.trapped && '被闷 · '}{RANK_LABELS[p.rank]}
      </b>
    </div>)}
  </section>;
}

interface Props {
  game: ReplayView;
  names: string[];
  report?: MatchAnalysis;
  save: (report: MatchAnalysis) => void;
  position: number;
  select: (position: number) => void;
  back: () => void;
  jump: (step: number) => void;
  practice: (step: number) => void;
}

export function AllianceReview({ game, names, report, save, position, select, back, jump, practice }: Props) {
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (report) return;
    let worker: Worker | undefined;
    const fail = () => {
      worker?.terminate();
      setError('推演未能启动，可以重试或返回复盘。');
    };
    try {
      worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<AnalysisMessage>) => {
        if ('progress' in data) return setProgress(data.progress);
        worker?.terminate();
        if ('report' in data) save(data.report);
        else setError(data.error);
      };
      worker.postMessage(game);
    } catch {
      fail();
    }
    return () => worker?.terminate();
  }, [game, report, save, attempt]);

  const item = report?.items[position];
  const viewer = game.viewer;
  const leading = (line: Line, n: number) => {
    const seat = line.leads[n];
    return seat == null ? '已结算' : seat === viewer ? '由我领牌' : '由' + relation(seat, viewer) + ' ' + names[seat] + ' 领牌';
  };
  return <section className="alliance-review" aria-label="联邦分析">
    <div className="alliance-nav">
      <button onClick={back}>返回复盘</button>
      <strong>联邦分析</strong>
      {report && <small>手动 {report.manual} 手 · 可对照 {report.items.length} 手</small>}
    </div>
    {!item || !report ? <div className="alliance-empty" role="status">
      <p>{error || (report ? '本局没有可对照的手动决策。' : '正在分别推演两条路线，已分析 ' + progress + ' 手…')}</p>
      {error && <button onClick={() => { setProgress(0); setError(''); setAttempt(a => a + 1); }}>重试</button>}
    </div> : <div className="alliance-scroll" key={item.index}>
      <div className="alliance-switch">
        <button disabled={!position} onClick={() => select(position - 1)}>上一手</button>
        <select aria-label="选择分析回合" value={position} onChange={e => select(Number(e.target.value))}>
          {report.items.map((i,n) => <option value={n} key={i.index}>第 {i.index + 1} 步 · {i.topic}</option>)}
        </select>
        <button disabled={position + 1 === report.items.length} onClick={() => select(position + 1)}>下一手</button>
      </div>
      <div className="alliance-context">{item.context}</div>
      <small className="alliance-actual">实战本方{game.settlement?.winningTeam === viewer % 2 ? '胜' : '负'} · 以下两路由高手 AI 续打</small>
      <div className="alliance-pair">
        <Result line={item.a} other={item.b} title="原出法" advised={item.same} names={names} viewer={viewer}/>
        <Result line={item.b} other={item.a} title="对照出法" advised={!item.same} names={names} viewer={viewer}/>
      </div>
      <div className="alliance-reading">
        <p><b>牌权</b>{item.change == null ? '两路后续领牌顺序相同。' :
          (item.change === 0 ? '下一轮，' : '往后第 ' + (item.change + 1) + ' 轮，') +
          '原出法' + leading(item.a, item.change) + '，对照出法' + leading(item.b, item.change) + '。'}</p>
        <p><b>大师思路</b>{item.reason}</p>
      </div>
      <div className="alliance-jump">
        <button onClick={() => jump(item.index)}>回看此步</button>
        {game.summary.level && <button className="primary" onClick={() => practice(item.index)}>从这手重打</button>}
      </div>
      <small className="alliance-note">两路从同一手实际余牌出发，各推演一次。大师按当时可见信息选牌，无法预知后续结果。名次和越小越好，净贡按抗贡前跨联邦的应收减应付计算。</small>
      <details className="alliance-detail">
        <summary>查看两路出牌</summary>
        <small>按各自牌序排列，省略无事件的过牌。</small>
        <div className="alliance-pair">
          {[item.a, item.b].map((line,i) => <div key={i}>
            <strong>{i ? '对照出法' : '原出法'}</strong>
            {line.sequence.map((move,n) => <div className="alliance-move" data-lead={move.lead} key={n}>
              {names[move.seat]}{move.lead ? ' 领' : ''} · <b>{move.text}</b>
              {move.note && <small>{move.note}</small>}
            </div>)}
          </div>)}
        </div>
      </details>
    </div>}
  </section>;
}
