import { ThemeSwitch } from '../ThemeSwitch.js';
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, BookOpen, SlidersHorizontal } from 'lucide-react';
import { ALL_RANKS_ASC, deckSpec, getPresetById, RULE_PRESETS, type RuleConfig } from '@gouji/shared';
import { CardFan } from '../Lobby/CardFan.js';
import { GoujiGuide } from './GoujiGuide.js';
import './rules.css';

function Chapter({ title, children }: { title: string; children: ReactNode }) {
  return <section className="book-chapter"><h2>{title}</h2>{children}</section>;
}

function Gameplay({ rules }: { rules: RuleConfig }) {
  const { bieSan, endgame, menPai, shaoPai, tribute, timers } = rules;
  const burnFirst = shaoPai.enabled && shaoPai.burnFirst;
  const wind = { next_teammate:'下一位联邦优先', opponent:'对头优先', clockwise_next:'顺时针下一位接风' }[endgame.jieFengMode];
  const { threes, fours, trimCount, trimRank } = deckSpec(rules);
  const ranks = ALL_RANKS_ASC.filter(rank =>
    rank !== 'SJ' && rank !== 'BJ' && (rank !== '3' || threes > 0) && (rank !== '4' || fours > 0)
    && (rank !== trimRank || trimCount < rules.deckCount * 4)
  );
  const menText = {
    last_three: '手里只剩一张 3 时，若刚出的牌被对手压住，就排在剩余名次的最后一位。联邦压你不算。',
    unopened_last: '结算时，排在末两名且没开点的玩家算被闷。',
    never_played_non3: '结算时，排在末两名且没出过 3 以外的牌，算被闷。',
    holding_joker_or_2_when_caught: '结算时，排在末两名且手里还有王或 2，算被闷。',
  };
  return (
    <>
      <Chapter title="入座与发牌">
        <p>六人分两队，交叉落座。隔座的两位是你的联邦，正对面是对头。尽早出完手牌，帮联邦争好名次。</p>
        <p>{threes === 6 && fours === 6 ? '每人一张 3、一张 4' :
          `${threes === 6 ? '每人一张 3' : threes ? '保留全部 3' : '去掉全部 3'}，${fours === 6 ? '每人一张 4' : fours ? '保留全部 4' : '去掉全部 4'}`}{trimCount > 0 && `，另抽掉 ${trimCount} 张 ${trimRank}`}。</p>
        {bieSan.enabled && <p><b>憋三买三</b>　{bieSan.autoBuyThree && '2 叫“钱”，一张 2 买一张 3。'}{bieSan.sixThrees
          ? '缺 3 先由联邦赠三，回一张小牌。联邦无多余的 3 才用钱买，买不到就重发。'
          : <>{bieSan.autoBuyThree ? '缺 3 时自动买三。' : '本房不自动买三。'}{bieSan.noThreeFallback === 'redealt' ? '仍缺 3 就重发，最多重发四次，之后缺 3 的人免憋。' : '仍缺 3 的人免憋。'}</>}3 留到最后一手单独出。</p>}
      </Chapter>
      <Chapter title="领牌与跟牌">
        <p>领牌时可出一张，也可出多张同点数的牌。其他人顺时针跟牌，<b>张数相同、点数更大</b>才能压，也可以过。无人再压，最后出牌的人领下一轮。</p>
        <p><b>自动过牌</b>　公开牌面已封顶，或按剩余张数确定无法跟牌且不能让牌时，系统自动过牌。仍有选择的玩家照常决定。</p>
        <p><b>牌序</b>　{ranks.join(' < ')}，花色不分大小。</p>
        {rules.wildcard.twoAsWildcard && <p><b>贴 2</b>　2 可以补足张数，按所贴的点数比大小。比如两张 8 加一张 2，当三张 8 出。</p>}
        <p><b>挂王</b>　总张数要相同，底牌必须同点且比上家大。对方只挂小王，必须用大王压。{rules.wildcard.doubleBeatsSingleBigJoker ? '对方挂一张大王，只能用两张大王压。挂两张大王就封顶。' : '只要带大王，就没人能压。'}</p>
        <p className="book-example">上家出 Q、Q、小王，你可以出 K、K、大王。换成 5、5、大王，底牌太小，压不住。</p>
      </Chapter>
      <Chapter title="够级与开点">
        <p>乱缠前，{burnFirst ? '先询问烧牌，无人烧才由对头接。' : '够级牌先由对头接。'}对头已走时，{endgame.deadOpponentGoujiMode === 'teammate_defend' ? '优先由他的联邦接牌。' : '按顺时针跟牌。'}</p>
        {!burnFirst && endgame.allowYield && shaoPai.enabled && <p><b>让牌</b>　对头可先让联邦决定是否烧牌。联邦只能烧或过。没人烧，回到对头压或过，不能再让。</p>}
        <GoujiGuide rules={rules} />
        {rules.kaiDian.enabled && <p className="book-example">例如，三张 Q 赢下本轮{fours ? '，有 4 就发 4 开点' : '，直接开点'}。{rules.wildcard.twoAsWildcard ? '两张 Q 贴一张 2 也够级，但不能开点。' : '三张 2 也够级，但不能开点。'}</p>}
        {!!fours && rules.kaiDian.enabled && <p>未开点时不能用 4 跟牌。剩四人或手里只剩 3、4 时解除限制，普通出 4 不补开点。</p>}
      </Chapter>
      <Chapter title="烧牌、闷牌与乱缠">
        {shaoPai.enabled ? <>
          <p><b>烧牌</b>　{burnFirst ? '对头应战前' : endgame.allowYield ? '对头过牌或让牌后' : '对头过牌后'}，{rules.kaiDian.enabled && '已开点的'}旁家可以烧。第一手要压住，可以不挂王。{shaoPai.mustHangJokerEveryHand ? (bieSan.enabled ? '之后每手须挂王，憋三时最后一手纯 3 除外。' : '之后每手须挂王。') : '之后不强制挂王。'}出完才算烧成。</p>
          {shaoPai.canBurnTeammate && <p><b>联邦优先</b>　先问出牌人的联邦，再问另一方。同队按座次依次决定。</p>}
          <p><b>解烧</b>　{!shaoPai.allowJieShao ? '对头不能直接解烧。' : shaoPai.firstHandJieShao ? '烧牌人的对头只有第一手能直接压，解烧不罚烧贡。' : '烧牌人的对头每手都能直接压，压住算烧漏。'}{shaoPai.mustHangJokerEveryHand && '断王也算烧漏。'}烧漏后{shaoPai.burnFailPenalty === 'instant_big_luo' ? '判大落' : tribute.enabled ? '罚烧贡' : '本局不进贡'}。</p>
          {shaoPai.allowCounterBurn && <p><b>反烧</b>　被烧者或其他符合条件的旁家可反烧，接手挂王出完。每次反烧重新算首手，只结算最后一段烧牌。</p>}
        </> : <p>本玩法关闭烧牌。</p>}
        <p><b>闷牌</b>　{menPai.enabled ? menText[menPai.condition] : '本玩法不判闷。'}</p>
        <p><b>乱缠</b>　{endgame.luanChanTrigger ? `场上只剩 ${endgame.luanChanTrigger} 人时不再起烧或反烧。已起烧的先按原规则打完，之后够级牌也按顺时针跟。` : '本玩法不进入乱缠。'}有人走完且没人压住最后一手，{wind}。{endgame.jieFengMode !== 'clockwise_next' && '没有符合条件的人时，由顺时针下一位接风。'}</p>
      </Chapter>
      <Chapter title="名次与胜负">
        <p>{endgame.playToFive ? '五人的名次确定后结算。' : '一方全部离场就结算，剩余玩家按手牌从少到多排名。'}名次依次为头科、二科、三科、四科、二落、大落。<b>三位联邦的名次相加，合计小的一方获胜。</b></p>
      </Chapter>
      <Chapter title="下局进贡">
        {tribute.enabled ? <>
          <p>先处理买三，再依次交点贡、烧贡、闷贡、落贡。每人只交自己手里的大王、小王、2，从大到小交，交完即止。收几张还几张，不足的免交。</p>
          <p>{rules.kaiDian.enabled && `没开点，给对头 ${rules.kaiDian.unopenedPenaltyTribute} 张点贡。`}{shaoPai.enabled && `被烧，给烧牌人 ${tribute.shaoTribute} 张烧贡。`}{menPai.enabled && `被闷，进 ${menPai.menTributeCount} 张闷贡。`}</p>
          <p>大落给头科 {tribute.luoTribute[0]} 张，二落给二科 {tribute.luoTribute[1]} 张。{!endgame.playToFive && '同联邦免落贡。'}{tribute.antiTributeRule !== 'none' && `进贡方有人拿到${tribute.antiTributeRule === 'four_jokers' ? '至少四张王' : '至少两张大王或三张王'}，全桌免贡。`}</p>
        </> : <p>本玩法关闭进贡，下局发牌后无需交牌或还牌。</p>}
      </Chapter>
      <p className="book-clock">出牌 {timers.turnSeconds} 秒{shaoPai.enabled && ` · 烧牌决定 ${timers.burnDecisionSeconds} 秒`}{tribute.enabled && ` · 进还贡 ${timers.tributeSeconds} 秒`}。超时由系统托管。</p>
    </>
  );
}

export function RoomOptions({ rules, compact = false }: { rules: RuleConfig; compact?: boolean }) {
  const { threes, fours } = deckSpec(rules);
  const switches: [string, string | boolean, string][] = [
    ['副数', rules.deckCount + ' 副', '四副或六副。每人一张 3、一张 4 时，四副每人 32 张，六副每人 48 张。'],
    ['留 3', threes === 6 ? '每人一张' : threes ? '全 3' : '去 3', !threes ? '本玩法移除全部 3。' : '单 3 全桌只留六张，每人一张。全 3 保留每副的所有 3，一人可能拿到多张。'],
    ['留 4', fours === 6 ? '每人一张' : fours ? '全 4' : '去 4', !threes ? '本玩法移除全部 4，用纯够级牌赢下本轮即可开点。' : '单 4 每人一张，全 4 随机分配，去 4 全桌都没有。纯够级赢下牌权后，有 4 须一次发完，无 4 直接开点。'],
    ['憋三买三', rules.bieSan.enabled, !threes ? '本玩法没有 3，无需买三或憋三。' : '买 3 只用 2，3 留到最后一手。关闭后不买三，3 可提前出。'],
    ['2 可贴普通牌', rules.wildcard.twoAsWildcard, '开启后可用 2 凑张数，按所贴的点数比大小，但不能开点。关闭后 2 不能贴普通牌。'],
    ['双大王压单大王', rules.wildcard.doubleBeatsSingleBigJoker ?? false, '四副、六副默认都关闭，带大王就封顶。开启后，K 加两张大王能压两张 Q 加一张大王。总张数仍须相同，底牌必须更大。'],
    [rules.menPai.condition === 'last_three' ? '单 3 被闷判落' : '闷牌罚贡', rules.menPai.enabled,
      rules.menPai.condition === 'last_three' ? '需先开启憋三。只剩单 3 时，刚出的牌被敌方压住就判末位。关闭后仍可等接风。'
      : rules.menPai.condition === 'holding_joker_or_2_when_caught' ? '末两名中，手里还有王或 2 的人判闷。'
      : rules.menPai.condition === 'never_played_non3' ? '末两名中，未出过非 3 牌的人判闷。关闭后不判闷。' : '末两名中，未开点的人判闷。关闭后不判闷。'],
    ['允许让牌', rules.shaoPai.enabled && !rules.shaoPai.burnFirst && rules.endgame.allowYield, '烧牌优先时无需再让。让牌可保留一次应战机会，直接过牌则放弃应战。'],
    ['五人定名次再结算', rules.endgame.playToFive, '开启后打到只剩一人。关闭后一方全部离场就结束，同联邦免落贡。'],
    [rules.kaiDian.enabled ? '开点后可烧牌' : '允许烧牌', rules.shaoPai.enabled, rules.kaiDian.enabled ? '已开点的旁家可以烧牌。关闭后下列四项均不生效。' : '本房无须开点即可烧牌。'],
    ['烧牌优先', rules.shaoPai.enabled && rules.shaoPai.burnFirst, '先问能烧的人，再问对头。关闭时先问对头。'],
    ['联邦优先烧牌', rules.shaoPai.enabled && rules.shaoPai.canBurnTeammate, '允许烧自己联邦的牌，出牌人的联邦排在另一队之前。同队按座次决定。'],
    ['首手解烧', rules.shaoPai.enabled && rules.shaoPai.allowJieShao && rules.shaoPai.firstHandJieShao, rules.shaoPai.allowJieShao ? '对头只能直接压起烧的第一手，压住解除烧牌，不罚烧贡。关闭时每手都能解，压住算烧漏。' : '本房不允许对头直接解烧。'],
    ['反烧', rules.shaoPai.enabled && rules.shaoPai.allowCounterBurn, '符合烧牌条件的非对头可接手烧。原烧停止，反烧者须重新按烧牌规则走完。'],
    ['下局进贡', rules.tribute.enabled, '开启后，先买三，再按点、烧、闷、落进贡。只交王和 2。关闭后只结算本局，不进贡。'],
  ];
  return <section className="book-options">
    {!compact && <><h2>建房时可以改什么？</h2>
    <p>{threes ? '先选地方玩法，再调整副数和留牌。' : '极速休闲固定去 3 去 4，不能调整留牌或开启憋三。'}其余开关在“展开更多设置”里。</p></>}
    <dl>{switches.map(([name, value, text]) => <div key={name}>
      <dt>{name}<span data-enabled={value !== false}>{typeof value === 'boolean' ? value ? '开启' : '关闭' : value}</span></dt>
      {!compact && <dd>{text}</dd>}
    </div>)}</dl>
  </section>;
}

type Props = { current?: RuleConfig; backLabel?: string; onBack?: () => void; inPlay?: boolean; showOptions?: boolean };

export function RulesPage({ current, backLabel = '返回大厅', onBack, inPlay, showOptions = false }: Props) {
  const [preset, setPreset] = useState(RULE_PRESETS[0]!);
  const [options, setOptions] = useState(showOptions);
  const rules = current ?? preset;
  const { total, perSeat } = deckSpec(rules);
  useEffect(() => {
    const old = document.title;
    document.title = '玩法规则 · 齐鲁够级';
    window.scrollTo(0, 0);
    return () => { document.title = old; };
  }, []);
  return <div className="game-shell rules-page">
    <header className="book-top">
      {onBack ? <button type="button" onClick={onBack}><ArrowLeft />{backLabel}</button>
        : <a href="/"><ArrowLeft />{backLabel}</a>}
      <div className="flex items-center gap-3">
        {inPlay ? <span className="book-active">对局中 · 计时继续</span> : <span className="brush">齐鲁够级</span>}
        <ThemeSwitch compact />
      </div>
    </header>
    <main className="rule-book">
      <div className="book-cover">
        <div>
          <h1 className="brush">玩法规则</h1>
          {current ? <strong>{current.name}</strong> :
            <select aria-label="切换地方玩法" value={preset.id} onChange={e => setPreset(getPresetById(e.target.value))}>
              {RULE_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>}
          <p>{rules.deckCount} 副牌　·　共 {total} 张　·　每人 {perSeat} 张</p>
        </div>
        <CardFan />
      </div>
      <nav aria-label="规则分类">
        <button type="button" aria-pressed={!options} onClick={() => setOptions(false)}><BookOpen />对局玩法</button>
        <button type="button" aria-pressed={options} onClick={() => setOptions(true)}><SlidersHorizontal />建房选项</button>
      </nav>
      {options ? <RoomOptions rules={rules} /> : <Gameplay rules={rules} />}
    </main>
  </div>;
}
