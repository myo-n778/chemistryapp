import type { ReactionCSVRow } from './reactionParser';

export function hydrogenCoefficient(value?: string): string | undefined {
  return value?.match(/^H⁺の係数 (\d+)$/u)?.[1];
}

export function completedEquation(equation: string, answer?: string) {
  const n = hydrogenCoefficient(answer);
  return n ? equation.replace('?H^+', n + 'H^+') : equation;
}

const units = {
  'org-r-024': ['プロピレン（プロペン）', 'ポリプロピレン', '–CH₂–CH(CH₃)–'],
  'org-r-025': ['塩化ビニル', 'ポリ塩化ビニル（PVC）', '–CH₂–CHCl–'],
  'org-r-026': ['スチレン', 'ポリスチレン', '–CH₂–CH(C₆H₅)–'],
} as const;
export function repeatUnit(condition: string): string | undefined {
  return condition.match(/^付加重合（(–.+–)）$/u)?.[1];
}

// The reagent is shared by modes 4 and 5. Keep the product out of the
// condition, and switch mode 5 only when all its alternatives are units.
export function targetUnit(row?: ReactionCSVRow): string | undefined {
  const entry = units[row?.questionId as keyof typeof units];
  if (!row || !entry || row.reagent !== '付加重合' || row.from !== entry[0] || row.to !== entry[1]) return;
  const options = row.reagentDistractors?.map(d => repeatUnit(d.text));
  if (options?.length === 3 && options.every(Boolean) && new Set([...options,entry[2]]).size === 4) return entry[2];
}

export function reagentPrompt(id: string | undefined, unit?: string): string {
  if (unit) return '付加重合でできる繰り返し単位は？';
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

// 旧画面では糖類と区別する設問。配信値を採点と質問の照合に使う。
const prefix = '糖鎖をもたない高分子・';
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
