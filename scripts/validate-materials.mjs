// Run with node scripts/validate-materials.mjs. No network or student data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import katex from 'katex';
import 'katex/contrib/mhchem';

const read = name => JSON.parse(readFileSync('learning/' + name + '.json', 'utf8'));
const compounds = read('compounds');
const names = new Set(compounds.map(row => row.name));
const experiments = read('experiments');
const reactions = read('reactions');
const inorganic = read('inorganic');
const active = row => row.learning_status === '使用';
const count = { organic: 0, inorganic: 0, products: 0, reagents: 0, A: 0, B: 0, C: 0 };

// The sheet uses integer coefficients, parentheses, complex ions, electrons and gas/solid arrows.
// Reject unknown syntax instead of silently omitting a species.
function totals(side) {
  const result = { charge: 0 };
  function add(target, source, coefficient) {
    for (const [atom, n] of Object.entries(source)) target[atom] = (target[atom] || 0) + n * coefficient;
  }
  for (const raw of side.split(/\s+\+\s+/)) {
    const species = raw.replace(/\\(?:up|down)arrow$/, '');
    const coefficient = species.match(/^\d+/)?.[0] || '';
    const charge = species.match(/\^(?:\{(\d*)([+-])\}|(\d*)([+-]))$/);
    const body = species.slice(coefficient.length, charge ? -charge[0].length : undefined);
    const factor = Number(coefficient || 1);
    assert(factor > 0 && body, raw);
    if (charge) {
      const sign = (charge[2] ?? charge[4]) === '+' ? 1 : -1;
      result.charge += sign * Number((charge[1] ?? charge[3]) || 1) * factor;
    }
    if (body === 'e') {
      assert.equal(charge?.[0], '^-', raw);
      continue;
    }
    const groups = [{}], closers = [];
    const tokens = body.match(/[A-Z][a-z]?\d*|[[(]|[)\]]\d*/g) || [];
    assert.equal(tokens.join(''), body, raw);
    for (const token of tokens) {
      if (token === '[' || token === '(') {
        groups.push({});
        closers.push(token === '[' ? ']' : ')');
        continue;
      }
      const [, symbol, digits] = token.match(/^(\D+)(\d*)$/);
      const n = Number(digits || 1);
      assert(n > 0, raw);
      if (symbol === ')' || symbol === ']') {
        assert.equal(closers.pop(), symbol, raw);
        const group = groups.pop();
        assert(Object.keys(group).length > 0, raw);
        add(groups.at(-1), group, n);
      } else add(groups.at(-1), { [symbol]: 1 }, n);
    }
    assert.equal(groups.length, 1, raw);
    add(result, groups[0], factor);
  }
  return result;
}
function chemical(tex) {
  katex.renderToString(tex, { throwOnError: true, strict: 'error', trust: false });
  const match = tex.match(/^\\ce\{(.+)\}$/);
  assert(match, tex);
  return match[1];
}
function unique(values, where) {
  assert(values.every(v => typeof v === 'string' && v.trim().length), where);
  const keys = values.map(v => v.normalize('NFKC').replace(/\s+/g, ''));
  assert.equal(new Set(keys).size, keys.length, where);
}
function choices(row, key, answer, column) {
  const ds = JSON.parse(row[column + '_distractors_json']);
  if (!answer) {
    assert.equal(ds.length, 0, row.question_id);
    return;
  }
  assert(ds.length >= 1 && ds.length <= 3 && ds.every(d => d.reason?.trim()), row.question_id);
  unique([answer, ...ds.map(d => d.text)], row.question_id);
  count[key]++;
}

assert.equal(names.size, 79);
unique([...experiments, ...reactions, ...inorganic].map(q => q.question_id), 'question IDs');
assert.deepEqual(reactions.filter(q => !active(q)).map(q => q.question_id), ['org-r-001', 'org-r-002']);
assert.deepEqual(inorganic.filter(q => !active(q)).map(q => q.question_id), ['inorg-082', 'inorg-087']);
assert([...reactions, ...inorganic].every(q => active(q) || q.learning_status === '保留'));

unique(experiments.map(q => q.question), 'knowledge prompts');
let threeChoices = 0;
for (const q of experiments) {
  assert(['organic', 'inorganic'].includes(q.category) && q.unit && q.explanation.trim(), q.question_id);
  const options = [1, 2, 3, 4].map(n => q[n]).filter(Boolean);
  assert([3, 4].includes(options.length) && /^[1-4]$/.test(q.answer) && q[q.answer]?.trim(), q.question_id);
  if (options.length === 3) threeChoices++;
  unique(options, q.question_id);
  count[q.category]++;
}
assert.equal(threeChoices, 2);
for (const key of ['reagent', 'to']) {
  unique(reactions.filter(active).map(q => [q.from, q[key]].join('|')), 'reaction prompt ' + key);
}
for (const r of reactions.filter(active)) {
  assert(names.has(r.from) && (names.has(r.to) || ['紫色になる', '二酸化炭素'].includes(r.to)), r.question_id);
  assert(r.description && r.learning_point && r.reagent, r.question_id);
  choices(r, 'products', r.to, 'product');
  choices(r, 'reagents', r.reagent, 'reagent');
}

assert.equal(inorganic.length, 96);
for (const q of inorganic) {
  if (q.reaction_after_ja === '反応しない') {
    assert.match(q.question_id, /^inorg-09[1-6]$/);
    assert.equal(q.products_tex, '反応しない');
    assert.equal(q.equation_tex, q.reactants_tex + '\\;\\nrightarrow');
    totals(chemical(q.reactants_tex));
    katex.renderToString(q.equation_tex, {throwOnError:true});
  } else {
    const coefficient = q.b_answer.match(/^H⁺の係数 (\d+)$/u)?.[1];
    if (coefficient) {
      assert.match(q.b_prompt, /H⁺の係数/u);
      assert.equal(q.equation_tex.split('?H^+').length, 2, q.question_id);
      const candidates = [q.b_answer, ...JSON.parse(q.b_distractors_json).map(d => d.text)];
      assert(candidates.every(value => /^H⁺の係数 \d+$/u.test(value)));
      const balanced = candidates.filter(value => {
        const [left, right] = chemical(q.equation_tex.replace('?H^+', value.split(' ')[1] + 'H^+')).split(' \\rightarrow ');
        const a=totals(left), b=totals(right);
        return [...Object.keys(a),...Object.keys(b)].every(key => a[key] === b[key]);
      });
      assert.deepEqual(balanced, [q.b_answer], q.question_id);
    }
    chemical(q.equation_tex);
    const complete = coefficient ? q.equation_tex.replace('?H^+', coefficient + 'H^+') : q.equation_tex;
    const sides = chemical(complete).split(/\s+(?:->|\\rightarrow|\\rightleftharpoons)\s+/);
    assert.deepEqual(sides, [chemical(q.reactants_tex), chemical(q.products_tex)], q.question_id);
    assert.deepEqual(totals(sides[0]), totals(sides[1]), q.question_id);
  }
  if (!active(q)) continue;
  assert(q.reaction_before_ja && q.reaction_after_ja && q.learning_point, q.question_id);
  assert.equal(Boolean(q.b_prompt), Boolean(q.b_answer), q.question_id);
  assert.equal(Boolean(q.c_prompt), Boolean(q.observations), q.question_id);
  choices(q, 'A', q.reaction_after_ja, 'a');
  choices(q, 'B', q.b_answer, 'b');
  choices(q, 'C', q.observations, 'c');
}
const used = inorganic.filter(active);
unique(used.map(q => [q.reactants_tex, q.a_context].join('|')), 'A');
unique(used.filter(q => q.b_answer).map(q => [q.equation_tex, q.b_prompt].join('|')), 'B');
unique(used.filter(q => q.observations).map(q => [q.reactants_tex, q.a_context, q.c_prompt].join('|')), 'C');
assert.deepEqual(count, { organic: 78, inorganic: 60, products: 32, reagents: 32, A: 94, B: 40, C: 66 });
const total = compounds.length * 3 + Object.values(count).reduce((a, b) => a + b, 0);
assert.equal(total, 639);
console.log('PASS', { balanced: inorganic.length - 6, noDisplacement: 6, rendered: inorganic.length * 3 - 6, count, total });
