const names = [
  '青衣剑客', '牡丹花主', '云游仙翁', '豪侠', '青竹女侠', '斗笠客',
  '泰山挑山工', '菏泽牡丹', '潍坊风筝', '青岛渔家女', '淄博烧烤', '济南泉韵',
  '红枫女侠', '月下书生', '紫藤茶客', '金甲军师', '琵琶乐师', '齐鲁掌柜',
];

export function Avatar({ id }: { id: number }) {
  const scene = id >= 6;
  const row = Math.floor((scene ? id - 6 : id) / 3);
  return (
    <span className="avatar" role="img" aria-label={names[id]} data-avatar={id}
      style={{ backgroundPosition: `${id % 3 * 50}% ${row * 100 / (scene ? 3 : 1)}%` }}
      data-scene={scene} />
  );
}

export { names as avatarNames };
