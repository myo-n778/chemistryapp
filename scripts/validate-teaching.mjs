// npm ci, then node scripts/validate-teaching.mjs. No browser or network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { loadTutorBank } from '../server/ai-tutor-bank.mjs';

const read = name => JSON.parse(readFileSync('learning/' + name + '.json','utf8'));
const data = ['compounds','reactions','experiments','inorganic'].map(read);
const [compounds, reactions, experiments, inorganic] = data;
const { questions } = loadTutorBank();
const { outputFiles } = await build({
  stdin: { contents: [
    "export {structureReason,typeReason} from './src/utils/compoundHints';",
    "export {knowledgeReason} from './src/utils/knowledgeHints';",
    "export {repeatUnit,polymerQuestion,targetUnit,hydrogenCoefficient,completedEquation} from './src/utils/studyQuestions';",
    "export {parseExperimentCSV} from './src/utils/experimentParser';",
    "export {parseReactionCSV} from './src/utils/reactionParser';",
    "export {parseCSV,csvToCompounds} from './src/utils/csvParser';",
    "export {compoundOptions} from './src/utils/learningChoices';",
    "export {parseInorganicCSV} from './src/data/gasLoader';",
    "export {typeDistractors,normalizeType} from './src/components/modes/CompoundTypeQuiz';",
  ].join('\n'), resolveDir:process.cwd() },
  format:'esm', platform:'node', bundle:true, write:false, loader:{'.css':'empty'},
  define:{'import.meta.env':'{}'},
});
const spec = 'data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64');
// Importing the quiz component registers an audio cleanup listener. No sound is played.
globalThis.window = new EventTarget();
const lib = await import(spec);
delete globalThis.window;
const columns = ['question','1','2','3','4','answer','explanation','question_id','category','unit'];
const csv = (rows,keys=Object.keys(rows[0])) => [keys, ...rows.map(row => keys.map(k => row[k] ?? ''))]
  .map(row => row.map(v => '"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
const C = lib.csvToCompounds(lib.parseCSV(csv(compounds)),[]);
const E = lib.parseExperimentCSV(csv(experiments,columns));
const R = lib.parseReactionCSV(csv(reactions));
const I = lib.parseInorganicCSV(csv(inorganic));
assert.deepEqual([C.length,E.length,R.length,I.length],[79,138,32,94]);

const known = new Set(), counts = new Map(), totals = {questions:0, wrong:0};
const choiceCounts = {}, details = [];
function check(cat, mode, id, correct, choices, point, prompt, structure) {
  const key = [cat,mode,id].join(':');
  const q = questions.get(key);
  assert(q && !known.has(key),key);
  known.add(key);
  assert.equal(q.correct, correct, key);
  assert.equal(q.explanation, point, key);
  assert.equal(q.prompt, prompt, key);
  assert.deepEqual(q.structure, structure, key);
  assert(!point.includes('undefined') && point.trim(),key);
  assert(choices.length && choices.length <= 3, key);
  assert.equal(new Set([correct,...choices.map(c=>c.text)]).size, choices.length+1,key);
  assert.equal(new Set(choices.map(c=>c.reason)).size, choices.length,key);
  for (const {text,reason} of choices) {
    assert(q.choices.includes(text),key+' unknown '+text);
    assert(reason && reason.trim().length >= 10 && reason !== point && reason.endsWith('。') && !reason.includes('undefined'),key+' '+text+' '+reason);
  }
  const kind = cat + '/' + mode;
  const c = counts.get(kind) || {questions:0, wrong:0};
  c.questions++; c.wrong+=choices.length; counts.set(kind,c);
  choiceCounts[choices.length+1]=(choiceCounts[choices.length+1]||0)+1;
  totals.questions++; totals.wrong+=choices.length;
  details.push({key,correct,point,choices});
}
for (const c of C) {
  const wrong = lib.compoundOptions(c,C).filter(a=>a.id!==c.id).map(a=>({text:a.name,reason:lib.structureReason(c,a)}));
  assert.equal(lib.structureReason(c,c),undefined);
  assert.equal(lib.structureReason({...c,name:'変更後'},C.find(a=>a.id===c.choiceIds[0])),undefined);
  check('organic','structure-to-name',c.id,c.name,wrong,c.learningPoint,'構造式に対応する名称は？（'+c.name+'）',c.structure);
  check('organic','name-to-structure',c.id,c.name,wrong,c.learningPoint,c.name+'の構造式は？',c.structure);
  const correct=lib.normalizeType(c.type);
  const alternatives=lib.typeDistractors(correct).map(text=>({text,reason:lib.typeReason(c,text,correct)}));
  assert.equal(lib.typeReason(c,correct,correct),undefined);
  if ((Number(c.id)>=60 && Number(c.id)<=70)||c.id==='79') assert(lib.polymerQuestion(correct), c.id);
  check('organic','compound-type',c.id,correct,alternatives,c.learningPoint,c.name+'の化合物の種類は？');
}
for(const r of R) {
  // The previous screen names only ethanol, which acid hydrolysis also produces.
  if (r.questionId==='org-r-018') {
    assert.equal(r.reagent,'NaOH（水溶液）');
    assert(!r.reagentDistractors.some(d=>d.text===R.find(q=>q.questionId==='org-r-017').reagent));
  }
  const u=lib.targetUnit(r);
  if(u) {
    assert.equal(r.reagent,'付加重合');
    assert.equal(lib.targetUnit({...r,to:'変更後'}),undefined);
    assert.equal(lib.targetUnit({...r,reagentDistractors:[]}),undefined);
    assert.equal(new Set([u,...r.reagentDistractors.map(d=>lib.repeatUnit(d.text))].filter(Boolean)).size,4);
  }
  check('organic','reaction',r.questionId,r.to,r.productDistractors,r.learningPoint,r.from+'に'+r.reagent+'：何ができる？');
  check('organic','substitution',r.questionId,r.reagent,r.reagentDistractors,r.learningPoint,r.from+'から'+r.to+'：何をした？');
}
for (const e of E) {
  const a = [e.option1,e.option2,e.option3,e.option4];
  const wrong=a.flatMap((text,i)=>text&&i+1!==e.correctAnswer ? [{text,reason:lib.knowledgeReason(e,i+1)}] : []);
  assert.equal(lib.knowledgeReason(e,e.correctAnswer),undefined);
  assert.equal(lib.knowledgeReason({...e,question:'変更後'},a.indexOf(wrong[0].text)+1),undefined);
  check(e.category,'experiment',e.questionId,a[e.correctAnswer-1],wrong,e.explanation,e.question);
}
for(const q of I) {
  const prompts={a:(q.a_context||'')+' '+q.reactants+'：生成物は？',b:q.equation+' '+q.b_prompt,c:q.reactants+' '+q.conditions+' '+q.c_prompt};
  for (const [mode,k] of [['a','products'],['b','conditions'],['c','observations']]) {
    if (!q[k]) continue;
    check('inorganic','inorganic-type-'+mode,q.id,q[k],q[mode+'_distractors'],q.learning_point,prompts[mode]);
  }
  if(q.conditions) assert(q.b_distractors.length>=2,q.id);
  if(q.b_prompt.includes('H⁺の係数')) {
    const n=lib.hydrogenCoefficient(q.conditions);
    assert(n && q.equation.includes('?H^+'),q.id);
    assert.equal(q.equation,q.equation_tex);
    assert(lib.completedEquation(q.equation,q.conditions).split('\\rightarrow')[0].trim().split(' + ').includes(n+'H^+'),q.id);
  }
}
assert.equal(I.filter(q=>q.b_prompt.includes('H⁺の係数')).length,5);
assert.equal(I.filter(q=>q.products==='反応しない').length,6);
assert.equal(R.filter(q=>lib.targetUnit(q)).length,3);
assert.equal(known.size,questions.size);
assert.equal(totals.questions,639);
assert.equal(totals.wrong,1878);
assert.deepEqual(choiceCounts,{2:2,3:35,4:602});
export { details };
console.log('TEACHING_PASS',totals,choiceCounts,Object.fromEntries(counts));
