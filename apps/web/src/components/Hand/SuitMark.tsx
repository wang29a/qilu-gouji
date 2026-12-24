import type { Suit } from '@gouji/shared';

// Suit codes are part of the game protocol. Only their printed forms change.
const names = { S: '泰山日出', H: '菏泽牡丹', C: '明湖亭', D: '潍坊纸鸢' } satisfies Record<Suit, string>;

// All four silhouettes span the full 100 × 100 square, including the sun
// and the kite's tail. Keep the cutouts broad enough for a small hand.
const marks = {
  S: (
    <>
      <circle cx="73" cy="16" r="16" fill="#dc8522"/>
      <path d="M0 90 16 49 23 52 36 12 46 8 62 54 73 39 82 44 100 90 83 87 60 91 35 86Z"/>
      <path fill="#ffe19e" d="m18 77 22-52 13 42-12-13-5 10-3-12Zm41 0 16-28 10 27-11-13Z"/>
      <path d="M2 96Q24 87 49 94Q73 101 98 94Q87 100 74 100Q64 100 49 98Q25 92 2 96Z"/>
    </>
  ),
  H: (
    <>
      <path d="M50 0Q65 0 68 13Q82 7 90 19Q97 27 88 39Q100 40 100 54Q100 68 85 69Q91 81 80 89Q69 97 60 87Q59 100 46 100Q31 100 30 86Q18 92 10 80Q5 69 14 62Q0 61 0 47Q0 33 14 32Q8 20 20 12Q30 6 38 15Q39 0 50 0Z"/>
      <g fill="#ffdb85">
        <path d="M50 14Q59 21 53 34Q42 29 50 14ZM22 23Q38 22 39 40Q24 39 22 23ZM80 26Q79 41 63 42Q64 28 80 26ZM11 47Q22 39 34 51Q20 58 11 47ZM88 53Q76 62 66 51Q77 42 88 53ZM23 74Q22 59 40 60Q39 72 23 74ZM75 76Q59 75 59 61Q74 60 75 76ZM46 87Q39 73 50 66Q60 79 46 87Z"/>
        <circle cx="50" cy="50" r="10"/>
      </g>
    </>
  ),
  C: (
    <>
      <path d="M46 0H54V9Q80 31 100 19Q95 41 82 41H18Q5 41 0 19Q20 31 46 9Z"/>
      <path d="M21 38H79V48Q89 53 100 46Q96 62 84 64H16Q4 62 0 46Q11 53 21 48ZM18 62H31V87H18ZM69 62H82V87H69ZM9 85H91V92H9ZM2 94H98V100H2Z"/>
      <path fill="#ffda83" d="M50 14 66 30H34ZM27 41H73V46H27Z"/>
      <path fill="#d78b20" d="M43 64H57V78L50 84 43 78Z"/>
    </>
  ),
  D: (
    <>
      <path d="M50 0C61 0 65 11 63 22L100 9 94 37 63 56 84 100 50 77 16 100 37 56 6 37 0 9 37 22C35 11 39 0 50 0Z"/>
      <path fill="#ffde8d" d="M10 21 39 31 29 35 39 48 14 34ZM90 21 61 31 71 35 61 48 86 34ZM50 30 58 43 50 58 42 43ZM50 61 66 81 50 71 34 81Z"/>
      <circle cx="45" cy="14" r="4" fill="#fff4c5"/>
      <circle cx="55" cy="14" r="4" fill="#fff4c5"/>
    </>
  ),
};

export function SuitMark({ suit, size = '1em' }: { suit: Suit; size?: string }) {
  return (
    <svg className="suit-mark" viewBox="0 0 100 100" width={size} height={size}
      fill="currentColor" role="img" aria-label={names[suit]}>
      {marks[suit]}
    </svg>
  );
}
