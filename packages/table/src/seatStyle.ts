// Shared Pixi materials and the offline texture baker use the same faction colours.
export function seatStyle(day: boolean, offset: number, isActive: boolean, isPlayed: boolean, isDuelAttacker: boolean) {
  const isRival = offset === 3;
  const isAlly = offset % 2 === 0;
  const bgFill = isRival
    ? day
      ? 0xf4e8dc
      : 0x1e0e0e
    : day
      ? 0xf5eedf
      : 0x0a2526;
  const roleFill = isActive
    ? 0xd5a253
    : isRival
      ? day
        ? 0x7a2119
        : 0x5a1914
      : isAlly
        ? isPlayed
          ? day
            ? 0xe2c794
            : 0x16413d
          : day
            ? 0xeae0c8
            : 0x0f3633
        : isPlayed
          ? day
            ? 0xd7ccb5
            : 0x1c3136
          : day
            ? 0xddd4c1
            : 0x142428;
  const borderColor = isActive
    ? 0xfff0c4
    : isDuelAttacker
      ? day
        ? 0xb83324
        : 0xe8644e
      : isRival
        ? day
          ? 0x9c2b1e
          : 0xd9614c
        : isAlly
          ? day
            ? 0xa87c36
            : 0xd5a253
          : day
            ? 0x7b8882
            : 0x7b9894;
  const borderW = isActive ? 2.2 : isDuelAttacker ? 1.9 : isPlayed || isRival ? 1.5 : 1.05;
  return { bgFill, roleFill, borderColor, borderW };
}
