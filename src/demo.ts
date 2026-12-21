// Sample artwork only. The normal image viewer handles paging and zoom.
export const samples = {
  yokado: ["ねこ青果", "#296197"],
  garden: ["しば市場", "#18725e"],
  fuji: ["ことり堂", "#854673"],
  yaoko: ["こぐま屋", "#b63e29"],
  inageya: ["うさぎ商店", "#49722e"],
} as const;

const items = [
  ["🍅", "トマト", "1個", 98],
  ["🥦", "ブロッコリー", "1株", 168],
  ["🍊", "みかん", "1袋", 298],
  ["🍎", "りんご", "1個", 148],
  ["🥕", "にんじん", "3本", 128],
  ["🍇", "ぶどう", "1房", 398],
  ["🍞", "食パン", "1斤", 158],
  ["🥛", "牛乳", "1本", 198],
  ["🥚", "たまご", "10個", 248],
  ["🧀", "チーズ", "1袋", 298],
  ["🍙", "おにぎり", "1個", 108],
  ["🍮", "プリン", "1個", 118],
] as const;

export function samplePages(id: keyof typeof samples) {
  const [shop, ink] = samples[id];
  const offset = Object.keys(samples).indexOf(id);
  return ["青果のお買い得市", "朝食とおやつ"].map((title, side) => {
    const cards = Array.from({ length: 6 }, (_, i) => {
      const [icon, name, unit, price] = items[side * 6 + ((i + offset) % 6)];
      return `<g transform="translate(${18 + (i % 2) * 348} ${154 + Math.floor(i / 2) * 226})">
        <rect width="336" height="214" rx="14" fill="white"/>
        <text x="168" y="48" text-anchor="middle" font-size="36">${name}</text>
        <text x="78" y="162" text-anchor="middle" font-size="105">${icon}</text>
        <text x="308" y="98" text-anchor="end" font-size="29" font-weight="400">${unit}</text>
        <text x="312" y="178" text-anchor="end" font-size="70" fill="#c32e1d">${price + offset * 10}<tspan font-size="34">円</tspan></text>
      </g>`;
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="876" font-family="sans-serif" font-weight="bold" fill="#29382c">
      <rect width="720" height="876" fill="#fff0bc"/>
      <path d="M0 0H720V130Q360 162 0 130Z" fill="${ink}"/>
      <g text-anchor="middle">
        <text x="360" y="45" fill="#fff5be" font-size="30">＼ ${shop} ／</text>
        <text x="360" y="112" fill="white" font-size="64">${title}</text>
        <text x="360" y="856" font-size="26" font-weight="400">表示価格はすべて税込です</text>
      </g>${cards.join("")}</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  });
}
