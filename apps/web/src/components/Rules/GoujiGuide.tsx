import type { RuleConfig } from '@gouji/shared';

export function GoujiGuide({ rules }: { rules: RuleConfig }) {
  const { goujiThreshold: limit, wildcard, deckMode } = rules;
  const hasFour = deckMode === 'single4' || deckMode === 'full_216';
  return (
    <div className="gouji-guide">
      <h4>够级标准</h4>
      <div className="thresholds">
        {(['10', 'J', 'Q', 'K', 'A', '2'] as const).map(rank => (
          <div key={rank}>
            <strong>{rank}</strong>
            <span>≥ {rank === '2' ? limit.pureTwosMinCount : limit.rankMinCount[rank]} 张</span>
          </div>
        ))}
      </div>
      <p>纯王算够级。{limit.withJokerIsGouji ? '普通牌挂王也算够级。' : '普通牌挂王看底牌是否达标。'}
        {!wildcard.twoAsWildcard ? '2 不能贴普通牌。' : limit.withTwoIsGouji ? '贴 2 直接够级。' : '贴 2 计入普通牌的张数。'}</p>
      <p>挂王也要底牌更大。{wildcard.doubleBeatsSingleBigJoker ? '本房可用双大王压单大王。' : '本房带大王就封顶。'}</p>
      {rules.kaiDian.enabled && <>
        <p><b>开点只认达标的纯 10、J、Q、K、A。</b>挂王、贴 2、纯王、纯 2 都不能开点。</p>
        <p>场上还有五人或六人时，用这样的纯牌赢下本轮{hasFour ? '，再一次领出手里全部的 4 才开点。' : '就开点。'}
          {deckMode === 'full_216' && '起手无 4，赢下本轮就开点。'}</p>
        {hasFour && <p><b>发 4 弃点</b>　没赢纯够级也可在领牌时单独发完全部 4，本局不能再开点或烧牌。{rules.tribute.enabled && rules.kaiDian.unopenedPenaltyTribute > 0 && `下局给对头 ${rules.kaiDian.unopenedPenaltyTribute} 张点贡。`}</p>}
      </>}
    </div>
  );
}
