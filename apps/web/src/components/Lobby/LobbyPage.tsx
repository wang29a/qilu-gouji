import { ReplayDialog } from '../Replay/ReplayDialog.js';
import { Dialog } from '../Dialog.js';
import {
  BOT_LEVELS, BOT_LEVEL_NAMES, BOT_TURN_SECONDS, BotTurnSecondsSchema, DEFAULT_BOT_LEVEL,
  RULE_PRESETS, deckSpec, mergeRuleConfig, type BotLevel, type BotTurnSeconds, type RuleConfig, type RuleConfigOverrides,
} from '@gouji/shared';
import { Avatar } from '../Avatar.js';
import { ProfileForm } from './ProfileForm.js';
import { CardFan } from './CardFan.js';
import { History, Pencil, Plus, RefreshCw, Sliders, Users } from 'lucide-react';
import { useState } from 'react';
import { useGameStore } from '../../store/useGameStore.js';

export function LobbyPage({ reading, onOptions }: { reading: boolean; onOptions: (draft: RuleConfig) => void }) {
  const { connected, playerId, nickname, avatar, rooms, refreshRooms, createRoom, joinRoom } =
    useGameStore();

  const [review, setReview] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [roomName, setRoomName] = useState('周末快乐够级房');
  const [botLevel, setBotLevel] = useState<BotLevel>(() =>
    BOT_LEVELS.find(level => level === localStorage.getItem('gouji_bot_level')) ?? DEFAULT_BOT_LEVEL);
  const [botTurnSeconds, setBotTurnSeconds] = useState(() => {
    const saved = BotTurnSecondsSchema.safeParse(Number(localStorage.getItem('gouji_bot_turn_seconds')));
    return saved.success ? saved.data : BOT_TURN_SECONDS.default;
  });
  const [rules, setRules] = useState(RULE_PRESETS[0]!);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const update = (patch: RuleConfigOverrides) => setRules(current => mergeRuleConfig(current, patch));
  const { total, perSeat, trimCount, trimRank, threes } = deckSpec(rules);
  const handleCreate = () => {
    const { deckCount, deckMode, bieSan, wildcard, menPai, endgame, tribute, shaoPai } = rules;
    createRoom(roomName.trim() || '够级房间', rules.id, {
      deckCount, deckMode, bieSan, wildcard, menPai, endgame, tribute, shaoPai,
    }, botLevel, botTurnSeconds);
    localStorage.setItem('gouji_bot_turn_seconds', String(botTurnSeconds));
    localStorage.setItem('gouji_bot_level', botLevel);
    setShowCreate(false);
  };

  if (!playerId) return <main className="entry"><ProfileForm /></main>;

  return (
    <main className="club-panel">
      {review && <ReplayDialog close={() => setReview(false)} />}
      {editing && (
        <Dialog label="编辑资料" onClose={() => setEditing(false)}>
          <ProfileForm onClose={() => setEditing(false)} />
        </Dialog>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700 pb-5">
        <div className="flex items-center gap-4 min-w-0">
          <button type="button" className="profile-link" onClick={() => setEditing(true)} aria-label="修改昵称和头像">
            <Avatar id={avatar} />
            <span><span className="block truncate font-bold text-slate-100">{nickname}</span>
              <span className="mt-1 flex items-center gap-1 text-xs text-amber-300"><Pencil size={13}/>编辑资料</span>
            </span>
          </button>
          <h1 className="brush text-3xl hidden sm:block border-l border-slate-700 pl-4">牌友大厅</h1>
        </div>
        <div className="lobby-actions flex items-center gap-2.5">
          <button type="button" onClick={() => setReview(true)} className="secondary"><History size={16}/>复盘</button>
          <button type="button" onClick={refreshRooms} className="secondary" aria-label="刷新" title="刷新">
            <RefreshCw size={16} />
          </button>
          <button type="button" disabled={!connected} onClick={() => setShowCreate(true)} className="gold">
            <Plus size={18} />创建房间
          </button>
        </div>
      </div>

      {/* Room List */}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rooms.length === 0 ? (
          <div className="col-span-full flex flex-col items-center py-11 text-center">
            <CardFan />
            <h2 className="text-xl font-bold text-amber-200">还没有房间</h2>
            <p className="mt-2 text-sm text-slate-400">单人可用 AI 补位</p>
          </div>
        ) : (
          rooms.map((r) => (
            <div
              key={r.roomId}
              className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900 p-4 shadow-md"
            >
              <div>
                <h3 className="truncate font-bold text-white" title={r.name}>{r.name}</h3>
                <p className="mt-1 text-xs text-amber-300">{r.presetName} · <span className="inline-block">{BOT_LEVEL_NAMES[r.botLevel]} AI · 约 {r.botTurnSeconds} 秒</span></p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3">
                <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                  <Users className="h-3.5 w-3.5" /> {r.occupiedCount}/6 (真人 {r.humanCount})
                </span>
                {r.status === 'WAITING' && r.occupiedCount < 6 ? (
                  <button type="button" disabled={!connected} onClick={() => joinRoom(r.roomId)}
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-400">
                    加入
                  </button>
                ) : (
                  <span className="rounded-full bg-amber-500/20 px-2 py-1 text-xs font-bold text-amber-300">
                    {r.status === 'WAITING' ? '已满员' : '对局中'}
                  </span>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create Room Modal */}
      {showCreate && !reading && (
        <Dialog label="创建房间" onClose={() => setShowCreate(false)}>
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-1">
              <h2 className="text-xl font-black text-white">创建房间</h2>
              <button type="button" className="py-2 text-xs text-amber-300 hover:underline"
                onClick={() => onOptions(rules)}>选项说明</button>
            </div>

            <div className="mt-4">
              <label htmlFor="roomName" className="mb-1 block text-xs font-semibold text-slate-300">房间名</label>
              <input
                type="text"
                id="roomName" maxLength={32} value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white"
              />
            </div>

            <label className="mt-3 block text-xs font-semibold text-slate-300">
              玩法预设
              <select aria-label="玩法预设" value={RULE_PRESETS.includes(rules) ? rules.id : ""}
                onChange={e => setRules(RULE_PRESETS.find(p => p.id === e.target.value)!)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-amber-200">
                {!RULE_PRESETS.includes(rules) && <option disabled value="">自定义 · {rules.name.split("·")[0]}</option>}
                {RULE_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <div className="mt-4 space-y-3">
              <Choices<BotLevel> label="AI 等级" value={botLevel}
                choices={BOT_LEVELS.map(level => [level, BOT_LEVEL_NAMES[level]])}
                choose={setBotLevel} />
              <Choices<BotTurnSeconds> label="AI 出牌" value={botTurnSeconds}
                choices={BOT_TURN_SECONDS.choices.map(seconds => [seconds, `${seconds} 秒`])}
                choose={setBotTurnSeconds} />
              <Choices label="副数" value={rules.deckCount} choices={[[4, '四副'], [6, '六副']]}
                choose={deckCount => update({ deckCount })} />
              {threes > 0 && <>
                <Choices label="留 3" value={rules.bieSan.sixThrees} choices={[[true, '每人一张 3'], [false, '全 3']]}
                  choose={sixThrees => update({ bieSan: { sixThrees } })} />
                <Choices label="留 4" value={rules.deckMode}
                  choices={[['single4', '每人一张 4'], ['full_216', '全 4'], ['no4_192', '去 4']]}
                  choose={deckMode => update({ deckMode })} />
              </>}
            </div>
            <p aria-live="polite" className="mt-3 text-center text-xs text-slate-300">
              <strong className="text-amber-200">每人 {perSeat} 张</strong> · 共 {total} 张
              {!threes && ' · 去 3 去 4'}
              {trimCount > 0 && ` · 抽掉 ${trimCount} 张 ${trimRank}`}
            </p>

            <div className="mt-4">
              <button
                type="button"
                aria-expanded={showAdvanced} onClick={() => setShowAdvanced(!showAdvanced)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:underline"
              >
                <Sliders className="h-3.5 w-3.5" />
                {showAdvanced ? '收起设置' : '更多设置'}
              </button>

              {showAdvanced && (
                <div className="mt-2.5 grid grid-cols-2 gap-3 rounded-xl bg-slate-950 p-3 text-xs text-slate-200 sm:grid-cols-3">
                  {!!threes && <label><input type="checkbox" checked={rules.bieSan.enabled}
                    onChange={e => update({ bieSan: { enabled: e.target.checked, autoBuyThree: e.target.checked } })} /> 憋三买三</label>}
                  <label><input type="checkbox" checked={rules.wildcard.twoAsWildcard}
                    onChange={e => update({ wildcard: { twoAsWildcard: e.target.checked } })} /> 2 可贴普通牌</label>
                  <label><input type="checkbox" checked={rules.wildcard.doubleBeatsSingleBigJoker}
                    onChange={e => update({ wildcard: { doubleBeatsSingleBigJoker: e.target.checked } })} /> 双大王压单大王</label>
                  <label><input type="checkbox" checked={rules.menPai.enabled}
                    disabled={rules.menPai.condition === 'last_three' && !rules.bieSan.enabled}
                    onChange={e => update({ menPai: { enabled: e.target.checked } })} /> {rules.menPai.condition === 'last_three' ? '单 3 被闷判落' : '闷牌罚贡'}</label>
                  <label><input type="checkbox" checked={rules.endgame.playToFive}
                    onChange={e => update({ endgame: { playToFive: e.target.checked } })} /> 五人定名次</label>
                  <label><input type="checkbox" checked={rules.shaoPai.enabled}
                    onChange={e => update({ shaoPai: { enabled: e.target.checked } })} /> 开点后可烧牌</label>
                  <label><input type="checkbox" checked={rules.tribute.enabled}
                    onChange={e => update({ tribute: { enabled: e.target.checked } })} /> 下局进贡</label>
                  {rules.shaoPai.enabled && <fieldset className="col-span-full grid grid-cols-2 gap-3 border-t border-slate-700 pt-2 sm:grid-cols-3">
                    <legend className="pr-2 font-semibold text-amber-200">烧牌细则</legend>
                    {([['burnFirst', '烧牌优先'], ['canBurnTeammate', '联邦优先烧牌'],
                      ['firstHandJieShao', '首手解烧'], ['allowCounterBurn', '反烧']] as const).map(([key, text]) =>
                      <label key={key}><input type="checkbox" checked={rules.shaoPai[key]}
                        onChange={e => update({ shaoPai: { [key]: e.target.checked } })} /> {text}</label>)}
                    {rules.shaoPai.burnFirst
                      ? <span className="col-span-2 text-amber-200">先询问烧牌，无需再让牌</span>
                      : <label><input type="checkbox" checked={rules.endgame.allowYield}
                          onChange={e => update({ endgame: { allowYield: e.target.checked } })} /> 允许让牌</label>}
                  </fieldset>}
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-xl bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleCreate}
                className="gold" disabled={!connected}
              >
                创建房间
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </main>
  );
}

function Choices<T extends boolean | string | number>({ label, value, choices, choose }: {
  label: string;
  value: T;
  choices: [T, string][];
  choose: (next: T) => void;
}) {
  return <div role="group" aria-label={label} className="flex items-center gap-2 text-xs">
    <span className="w-12 shrink-0 font-semibold text-slate-300">{label}</span>
    <div className="flex flex-1 gap-1 rounded-xl bg-slate-950 p-1">
      {choices.map(([key, text]) => <button key={text} type="button" aria-pressed={key === value}
        onClick={() => choose(key)}
        className={`min-h-9 flex-1 rounded-lg font-bold transition ${key === value ? 'bg-amber-200 text-slate-950' : 'text-slate-300 hover:bg-slate-800'}`}>
        {text}
      </button>)}
    </div>
  </div>;
}
