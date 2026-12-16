// 前の問題データを読み込んだままの場合は従来の問い方を保つ。
export function repeatUnit(condition: string): string | undefined {
  return condition.match(/^付加重合（(–.+–)）$/u)?.[1];
}

export function reactionCondition(condition: string): string {
  return repeatUnit(condition) ? '付加重合' : condition;
}

export function reagentPrompt(id: string | undefined, condition: string): string {
  if (repeatUnit(condition)) return '付加重合でできる繰り返し単位は？';
  if (id === 'org-r-017') return '酢酸とエタノールを得る条件は？';
  if (id === 'org-r-018') return 'エタノールと酢酸ナトリウムを得る条件は？';
  return 'この反応の条件は？';
}

// 分類名は配信元の文字列と同じにする。採点と質問の照合にも同じ値を使う。
const features = {
  60: '主鎖の各炭素にHが2個', 61: '主鎖にメチル基が結合', 62: '主鎖にClが結合',
  63: '側鎖にエステル結合', 64: '主鎖にヒドロキシ基が結合', 65: '主鎖にフェニル基が結合',
  66: '主鎖の各炭素にFが2個', 67: '主鎖にエステル結合',
  68: 'ポリアミド（ジアミンとジカルボン酸から）', 69: 'ポリアミド（ラクタムの開環から）',
  70: 'シス形（同じ側）', 79: 'トランス形（反対側）',
} as const;
const groups: Record<keyof typeof features, (keyof typeof features)[]> = {
  60: [61,62,66], 61: [60,64,65], 62: [61,64,66], 63: [64,65,67],
  64: [61,62,63], 65: [61,63,64], 66: [60,61,62],
  67: [63,68,69], 68: [63,67,69], 69: [63,67,68],
  70: [79], 79: [70],
};

// 旧画面も「高分子」として読み込める値を配信する。質問の照合には配信値をそのまま使う。
const prefix = '高分子・';
export const classificationLabel = (type: string) => type.startsWith(prefix) ? type.slice(prefix.length) : type;

export function polymerQuestion(type: string) {
  if (!type.startsWith(prefix)) return undefined;
  const key = (Object.keys(features).map(Number) as (keyof typeof features)[]).find(k => prefix + features[k] === type);
  if (!key) return undefined;
  const prompt = key === 70 || key === 79 ? 'C=Cの両側の主鎖はどちらの配置？'
    : key >= 67 ? '主鎖の結合やつくり方に合うものは？'
    : '図の繰り返し単位の特徴は？';
  return { prompt, alternatives: groups[key].map(k => prefix + features[k]) };
}
