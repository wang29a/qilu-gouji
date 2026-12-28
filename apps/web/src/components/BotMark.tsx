import { Brush, Crown, Feather, Flame, Hammer, Shield } from 'lucide-react';
import { personality, type Trait } from '@gouji/table/personality';

const marks = { 爽快: Flame, 沉静: Feather, 豪迈: Shield, 果断: Crown, 洒脱: Brush, 机巧: Hammer } satisfies Record<Trait, typeof Flame>;

export function BotMark({ player }: { player: { nickname: string | null; isBot: boolean } }) {
  const style = personality(player);
  if (!style) return null;
  const Icon = marks[style.trait];
  return <span className="inline-flex shrink-0 text-amber-200" title={style.trait} aria-label={style.trait} role="img">
    <Icon size={13} aria-hidden/>
  </span>;
}
