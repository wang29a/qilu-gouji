import { canForfeitPoint, projectStateForSeat, restoreDecision } from '@gouji/engine';
import { BOT_LEVEL_NAMES, RANK_LABELS, teamNet, type Card, type GameAction, type ReplayStep, type ReplayView } from '@gouji/shared';
import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';
import { Avatar } from '../Avatar.js';
import { groupCards, SpectatorHand } from '../Hand/HandRows.js';
import { quickFollows } from '@gouji/table/quickFollow';
import { burnActionLabel, selectionLabel } from '@gouji/table/tableLabels';
import { describeCards, describeStep, highlight, relation } from './review.js';
import { analyzeMasterDecision } from './advisor.js';
import { outcome, themes, type Daily } from './daily.js';
import { advance, divergence, rememberPractice, type Branch } from './practice.js';

export function PracticeBoard({ game, start, back, backLabel = '返回复盘', coached, daily, solved, onNextPuzzle }: {
  game: ReplayView; start: number; back: () => void; backLabel?: string; coached?: boolean; daily?: Daily; solved?: () => void; onNextPuzzle?: () => void;
}) {
  const { viewer, steps, summary } = game;
  const player = useGameStore(s => s.playerId);
  const [index, setIndex] = useState(start);
  const [branch, setBranch] = useState<Branch>();
  const [selected, setSelected] = useState<number[]>([]);
  const [fullLog, setFullLog] = useState(false);
  const [auto, setAuto] = useState(false);
  const [showAdvice, setShowAdvice] = useState(false);
  const [error, setError] = useState('');
  const opening = useMemo(() => {
    if (daily) return { state: daily.opening, moves: [] };
    try { return { state: restoreDecision(game, index), moves: [] }; }
    catch { return undefined; }
  }, [game, index, daily]);
  const current = branch ?? opening;
  const result = daily && current && outcome(daily,current);
  const view = current && projectStateForSeat(current.state, viewer);
  const myTurn = view?.turnSubState.actor === viewer;
  const choices = steps.flatMap((s,i) => s.seat === viewer && !s.forcedPass ? [i] : []);
  const name = (s: number) => viewer === s ? '我' : game.players[s].nickname;
  function reset(i: number) {
    setAuto(false);
    setFullLog(false);
    setShowAdvice(false);
    setBranch(undefined);
    setIndex(i);
    setSelected([]);
    setError('');
  }

  function run(from: Branch, action?: GameAction) {
    try {
      let next = advance(game, from, action);
      // Yield to the browser between small batches, including when skipping to settlement.
      for (let i = 1; i < 8 && (!daily || outcome(daily,next) === undefined) && next.state.phase === 'PLAYING' &&
        (auto || next.state.turnSubState.actor !== viewer || next.state.seats[viewer].finishRank); i++) {
        next = advance(game, next);
      }
      if (daily && outcome(daily,next)) solved?.();
      setBranch(next);
      setSelected([]);
      setShowAdvice(false);
      setError(!daily && player && next.state.settlement ? rememberPractice(player, game, index, next.state) || '' : '');
    } catch (e) {
      setAuto(false);
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (!current || result !== undefined || current.state.settlement || error || (!auto && myTurn)) return;
    const timer = window.setTimeout(() => run(current), 16);
    return () => window.clearTimeout(timer);
  }, [current, myTurn, auto, error, result]);

  const names = game.players.map((_,n) => name(n));
  const log = [...steps.slice(0,index), ...(current?.moves ?? [])];
  const offset = daily && !fullLog ? Math.min(index, Math.max(0,log.length-3)) : 0;
  const last = view?.currentTrick.lastPlay;
  const allowed = view?.allowedActions ?? [];
  const forced = view?.turnSubState.mustPlayFour;
  const picked = view?.myHand.filter(c => forced ? c.rank === '4' : selected.includes(c.id)) ?? [];
  function pick(card: Card) {
    if (!view || forced) return;
    if (canForfeitPoint(view, viewer)) {
      const fours = view.myHand.filter(c => c.rank === '4').map(c => c.id);
      if (card.rank === '4' || fours.some(id => selected.includes(id))) {
        setSelected(card.rank !== '4' ? [card.id] : selected.includes(card.id) ? [] : fours);
        setError('');
        return;
      }
    }
    const follow = !selected.length && quickFollows(view, groupCards(view.myHand)).get(card.rank);
    if (follow) {
      setSelected([card, ...view.myHand.filter(c => c.rank === card.rank && c.id !== card.id)].slice(0,follow.length).map(c => c.id));
    } else setSelected(selected.includes(card.id) ? selected.filter(id => id !== card.id) : [...selected, card.id]);
    setError('');
  }
  const busy = !myTurn || auto;
  const settled = current?.state.settlement;
  const advice = useMemo(
    () => (showAdvice && current && myTurn ? analyzeMasterDecision(current.state, viewer, daily, current.moves) : null),
    [showAdvice, current, myTurn, viewer, daily]
  );
  return <section className="practice" data-daily={daily?.goal}>
    <div className="practice-nav">
      {daily ? <strong>{themes[daily.goal][1]}</strong> : <>
      <button onClick={back}>{backLabel}</button>
      <select aria-label="选择重打步骤" value={index} onChange={e => reset(+e.target.value)}>
        {choices.map(i => <option key={i} value={i}>第 {i+1} 步 · {steps[i].lead ? '领牌' : '应牌'}</option>)}
      </select></>}
      {result === undefined && <button onClick={() => reset(index)}>重来</button>}
      <small>练习 · {summary.level && BOT_LEVEL_NAMES[summary.level]} AI</small>
    </div>
    {daily && result !== undefined ? <div className="practice-target" role="status">
      <strong>{result ? '挑战成功' : '未达目标'}</strong>
      {!result && <p>{themes[daily.goal][2]}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button className={result && onNextPuzzle ? 'secondary' : 'primary'} onClick={() => reset(index)}>重试</button>
        {result && onNextPuzzle && <button type="button" className="primary" onClick={onNextPuzzle}>下一关</button>}
      </div>
    </div> : !view || !current ? <p>无法还原此步，请换一个回合。</p> : settled ?
      <Comparison game={game} index={index} branch={current}/> :
      <>
        <div className="practice-table">
          {(daily ? [2,3,4,1,0,5].map(n=>view.seats[(viewer+n)%6]) : view.seats).map(s =>
          <div key={s.seat} data-finished={!!s.finishRank} data-current={view.turnSubState.actor === s.seat}>
            {daily && <Avatar id={game.players[s.seat].avatar ?? 0}/>}
            <b>{name(s.seat)}</b><small>{s.seat !== viewer && relation(s.seat, viewer) + ' · '}{s.finishRank ? RANK_LABELS[s.finishRank] : (daily && daily.goal !== 'point') || coached ? '余 '+s.handCount+' 张' : s.openedPoint ? '已开点' : s.forfeitedPoint ? '弃点' : view.rules.kaiDian.enabled ? '未开点' : '在场'}</small>
          </div>)}
        </div>
        {(!daily || last || forced || view.turnSubState.mustHangJoker) && <div className="practice-target">
          <strong>{last ? name(last.seat) + ' · ' + describeCards(last.cards) : forced ? '发 4 开点' : view.turnSubState.mustHangJoker ? '领牌需挂王' : '领牌'}</strong>
          {last && <SpectatorHand cards={last.cards} />}
        </div>}
        <div className="practice-rack">
          <SpectatorHand cards={view.myHand} selected={new Set(picked.map(c => c.id))} onPick={busy || forced ? undefined : pick}/>
        </div>
        <div className="practice-actions">
          {busy ? <span role="status">AI 推演中 · 已走 {current.moves.length} 步</span> : <>
            <button className="primary" disabled={!picked.length} onClick={() => run(current, {
              type: 'PLAY_CARDS', cardIds: picked.map(c => c.id), asBurn: allowed.includes('BURN_PLAY'),
            })}>{forced ? '发 4 开点' : burnActionLabel(view) ?? '出牌'} {picked.length ? selectionLabel(picked,view) : ''}</button>
            {allowed.includes('PASS') && <button onClick={() => run(current, {type:'PASS'})}>过</button>}
            {allowed.includes('YIELD_TO_TEAM') && <button onClick={() => run(current, {type:'YIELD_TO_TEAM'})}>让牌</button>}
            <button disabled={!selected.length} onClick={() => { setSelected([]); setError(''); }}>清空</button>
            {!daily && <><button onClick={() => run(current)}>AI 走一步</button>
            <button onClick={() => { setError(''); setAuto(true); }}>AI 打完</button></>}
            <button type="button" aria-pressed={showAdvice} onClick={() => setShowAdvice(v => !v)}>
              {showAdvice ? '收起参谋' : '参谋提示'}
            </button>
          </>}
        </div>
        {advice && (
          <div className="advisor-strip" role="status">
            <div className="advisor-body">
              <span className="jinshi-seal advisor-seal" data-unlocked="true" aria-hidden="true">谋</span>
              <div className="advisor-copy">
                <div className="advisor-headline">
                  <strong>大师参谋：{advice.label}</strong>
                  {advice.isIronPlay && <em className="iron-seal">铁牌</em>}
                </div>
                <small>{advice.reason}</small>
              </div>
            </div>
            {advice.cardIds.length > 0 && !forced ? (
              <button type="button" className="secondary" onClick={() => setSelected(advice.cardIds)}>
                填入推荐牌
              </button>
            ) : (advice.action.type === 'PASS' || advice.action.type === 'YIELD_TO_TEAM') && current ? (
              <button type="button" className="secondary" onClick={() => run(current, advice.action)}>
                采用此策
              </button>
            ) : null}
          </div>
        )}
      </>}
    {error && <p role="alert">{error}</p>}
    {daily && <button className="daily-history" aria-expanded={fullLog} onClick={() => setFullLog(!fullLog)}>
      {fullLog ? '收起牌谱' : '查看完整牌谱'}
    </button>}
    <div className="practice-log">
      {log.slice(offset).map((s,i) => <div key={i+offset} data-changed={i+offset>=index}>
        <span>{i+offset+1} · {name(s.seat)}</span><b>{s.lead && '领出 '}{describeStep(s)}</b>
        <small>{s.events.map(e => highlight(e,names)).filter(Boolean).join(' · ')}</small>
      </div>).reverse()}
    </div>
  </section>;
}

function Comparison({ game, index, branch }: { game: ReplayView; index: number; branch: Branch }) {
  const { viewer, players } = game;
  const original = game.steps.slice(index);
  const diff = divergence(original,branch.moves);
  const team = viewer % 2;
  const rows = [original, branch.moves];
  function lead(moves: ReplayStep[], i: number) {
    const step = moves[i];
    return step ? '第 ' + (index+i+1) + ' 步 · ' + (step.seat === viewer ? '我' : players[step.seat].nickname) + '领牌' : '本局已结束';
  }
  return <>
    <strong>{diff ? '第 ' + (index+diff.index+1) + ' 步开始不同' : '两条走法一致'}</strong>
    <div className="comparison">{[game.settlement!, branch.state.settlement!].map((round,i) =>
      <div key={i}>
        <small>{i ? '本次重打' : '原对局'}{diff && ' · ' + describeStep(rows[i][diff.index])}</small>
        <h3>本方{round.winningTeam === team ? '胜' : '负'} · 净贡 {teamNet(round,viewer)}</h3>
        {players.map((p,s) => s%2 === team && <p key={s}>{s===viewer ? '我' : p.nickname} · {RANK_LABELS[round.rankings.find(r => r.seat === s)!.finishRank]}</p>)}
        {diff && <small>{diff.leads.every(n => n < 0) ? '后续领牌顺序相同' : <>首次牌权不同<br/>{lead(rows[i],diff.leads[i])}</>}</small>}
      </div>)}</div>
  </>;
}
