// node scripts/validate-structures.mjs [compounds.json]
// Validate the actual rows consumed by StructureViewer, including implicit aromatic H.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rows = JSON.parse(readFileSync(process.argv[2] || 'learning/compounds.json', 'utf8'));
const weights = {single:1, double:2, triple:3};
const valences = {C:4,H:1,O:2,N:3,'N⁺':4,'O⁻':1,'Na⁺':0,Br:1,Cl:1,F:1,I:1,'*':1};
const radii = {C:22,H:18,O:20,N:20,'N⁺':24,'O⁻':24,'Na⁺':29,Br:26,Cl:24,F:18,I:28,'*':0};
const polymers = new Set([51,52,60,61,62,63,64,65,66,67,68,69,70,79]);

// Expand grouped formulae, e.g. HOOC-(CH2)2-COOH. For a polymer count one unit.
function formula(text) {
  const stack=[{}];
  const source=text.replace(/[-–=]/g,'').replace(/n$/,'');
  const tokens=source.match(/[A-Z][a-z]?\d*|\(|\)\d*/g);
  assert.equal(tokens.join(''),source);
  for(const token of tokens) {
    if(token==='(') { stack.push({}); continue; }
    const [,symbol,count]=token.match(/^([^0-9]+)(\d*)$/);
    const group=symbol===')' ? stack.pop() : {[symbol]:1};
    const part=stack.at(-1);
    for (const [k,n] of Object.entries(group)) part[k]=(part[k]||0)+n*Number(count||1);
  }
  assert.equal(stack.length,1);
  return stack[0];
}
const dist=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
const orient=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
const crosses=([p,q],[r,s])=>orient(p,q,r)*orient(p,q,s)<0 && orient(r,s,p)*orient(r,s,q)<0;
const ids=new Set(rows.map(r=>r.id));
assert.equal(rows.length,79);
assert.equal(ids.size,79);
let bonds=0, atoms=0, implicit=0;
const fingerprints=new Map();
for(const [index,row] of rows.entries()){
  const id=Number(row.id), name=row.id+' '+row.name;
  assert.equal(id,index+1,name);
  const vertices=JSON.parse(row.atoms), edges=JSON.parse(row.bonds);
  const map=new Map(vertices.map(p=>[p.id,{...p,adj:new Map(),order:0}]));
  assert.equal(map.size,vertices.length,name);
  const points=[...map.values()],segments=[];
  for(const [i,p] of points.entries()){
    assert(p.id && Number.isFinite(p.x) && Number.isFinite(p.y) && Object.hasOwn(valences,p.element),name);
    for(const q of points.slice(i+1)) assert(dist(p,q)>radii[p.element]+radii[q.element]+6,name+' overlap '+p.id+' '+q.id);
  }
  for(const {from,to,type} of edges){
    const p=map.get(from),q=map.get(to),w=weights[type];
    assert(p && q && p!==q && !p.adj.has(to) && Number.isInteger(w),name+' invalid bond '+from+' '+to);
    p.adj.set(to,w);q.adj.set(from,w);p.order+=w;q.order+=w;
    for(const line of segments)assert(!crosses(line,[p,q]),name+' crossing');
    segments.push([p,q]);
    for(const r of points){
      if(p===r||q===r)continue;
      const u=((r.x-p.x)*(q.x-p.x)+(r.y-p.y)*(q.y-p.y))/dist(p,q)**2;
      if(u>0&&u<1)assert(Math.abs(orient(p,q,r))/dist(p,q)>radii[r.element]+5,name+' bond through '+r.id);
    }
  }
  const counts={};
  const ends=points.filter(p=>p.element==='*').sort((p,q)=>p.x-q.x);
  assert.equal(ends.length,polymers.has(id)?2:0,name);
  if(ends.length){
    assert(row.formula.endsWith(')n'),name);
    for(const p of points.filter(p=>p.element!=='*')){
      assert(p.x-radii[p.element]>ends[0].x+38 && p.x+radii[p.element]<ends[1].x-38,name+' bracket too close');
    }
  }
  function visit(first,blocked){
    const seen=new Set([first]);
    for(const key of seen)for(const k of map.get(key).adj.keys())if(k!==blocked)seen.add(k);
    return seen;
  }
  assert.equal(visit(points.find(p=>p.element==='C').id).size,points.length-(id===25?1:0),name+' disconnected');
  for(const p of points){
    if(p.element!=='*'){
      const key=p.element.replace(/[⁺⁻]/g,'');
      counts[key]=(counts[key]||0)+1;
      atoms++;
    }
    if(p.element==='C'&&p.order===3){
      const [a,b]=[...p.adj.keys()];
      assert(p.adj.size===2 && map.get(a).element==='C' && map.get(b).element==='C' && visit(a,p.id).has(b),name+' H omitted outside aromatic ring');
      counts.H=(counts.H||0)+1; implicit++;
    }else assert.equal(p.order,valences[p.element],name+' '+p.id);
  }
  assert.deepEqual(counts,formula(row.formula),name);
  assert.equal(points.filter(p=>p.element.includes('⁺')).length,points.filter(p=>p.element.includes('⁻')).length,name);
  const linked=(a,b,w=1)=>assert.equal(map.get(a)?.adj.get(b),w,name+' '+a+' to '+b);
  const up=(a,b)=>assert(map.get(a).y<map.get(b).y,name+' '+a+' above '+b);
  if(id===12) assert.equal(edges.filter(b=>b.type==='double').length,5);
  if([49,50,51,52,54,55].includes(id)){
    const prefixes=id===54||id===55?['L','R']:['G'];
    for(const c of prefixes){
      up(c+'6',c+'5');up(c+'2',c+'2O');up(c+'3O',c+'3');
      if(c==='R')up(c+'4','link');
      else if(id===55)up(c+'4O',c+'4');
      else up(c+'4',polymers.has(id)?'left':c+'4O');
      const branch=c==='R'||id===49?c+'1O':polymers.has(id)?c+'1O':'link';
      linked(c+'1',branch);
      if(id===52||(id===55 && c==='L'))up(branch,c+'1');
      else up(c+'1',branch);
    }
    if(id===54||id===55)linked('link','R4');
    if(id===50){linked('link','F2');up('F2','link');up('F1','F2');up('F3','F3O');up('F4O','F4');up('F5','F6');}
  }
  if(id===53||id===72){
    for(let j=1;j<6;j++){linked('C'+j,'C'+(j+1));up('C'+j,'C'+(j+1));}
    for(let j=id===53?3:2;j<=5;j++)assert.equal(map.get('C'+j+'O').x<map.get('C'+j).x,j===3,name);
    if(id===53)linked('C2','C2O',2);else linked('C1','carbonyl',2);
  }
  if(id===65)linked('C2','C4');
  if(id===69){linked('N','C1');linked('C6','C6O',2);}
  if(id===70){up('atom7','atom5');up('atom9','atom6');linked('atom5','atom6',2);}
  if(id===79){up('atom7','atom5');up('atom6','atom9');linked('atom5','atom6',2);}
  if([10,75,76].includes(id)){
    linked('atom19','atom26');
    linked(({10:'atom20',75:'atom21',76:'atom22'})[id],'atom30');
  }
  if([56,77,78].includes(id)){
    const byC=['C1','C2'].map(k=>[...map.get(k).adj.keys()].filter(x=>map.get(x).element==='Br').length);
    assert.deepEqual(byC,({56:[1,1],77:[1,0],78:[2,0]})[id],name);
  }
  const candidates=JSON.parse(row.choice_ids_json);
  assert(candidates.length>=1 && candidates.length<=3 && candidates.every(x=>ids.has(x)) && new Set([row.id,...candidates]).size===candidates.length+1,name);
  // Compare visible drawings independently of atom ids and ordering.
  const label=p=>[p.x,p.y,p.element].join(',');
  const graph=segments.map(([p,q])=>[label(p),label(q)].sort().join('/')+'='+p.adj.get(q.id)).sort().join('|');
  assert(!fingerprints.has(graph),name+' duplicate drawing '+fingerprints.get(graph));
  fingerprints.set(graph,name);
  bonds+=edges.length;
}
console.log('PASS', {structures:rows.length,repeatUnits:polymers.size,atoms,bonds,implicitHydrogens:implicit});
