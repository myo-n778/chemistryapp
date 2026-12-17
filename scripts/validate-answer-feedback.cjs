// Run with a local Vite dev server and Chrome. All remote calls are intercepted.
// Mount the real quiz components one question at a time. Exercise each wrong
// choice and its paired feedback, including the shuffled-choice lookup.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const app = new URL(process.env.APP_URL || 'http://127.0.0.1:5173/');
assert(['localhost','127.0.0.1'].includes(app.hostname));
const load = file => JSON.parse(readFileSync('learning/'+file+'.json','utf8'));
const csv = (rows,keys=Object.keys(rows[0])) => [keys,...rows.map(row=>keys.map(key=>row[key]||''))]
  .map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
const fixtures={
  compounds:csv(load('compounds')), reactions:csv(load('reactions')),
  experiment:csv(load('experiments'),['question','1','2','3','4','answer','explanation','question_id','category','unit']),
  'inorganic-new':csv(load('inorganic')),
};
const components = ['StructureToName','NameToStructure','CompoundType','Reaction','Substitution','Experiment',
  'inorganic/TypeA','inorganic/TypeB','inorganic/TypeC','Experiment'];
const names = ['structure-to-name','name-to-structure','compound-type','reaction','substitution','experiment',
  'inorganic-type-a','inorganic-type-b','inorganic-type-c','experiment'];
async function exercise({components}) {
  const loadModule = path => import(path);
  const [{default:React},client,dom, {AiTutorSession}, {TextSizeControl}, data, {setSoundSet}] = await Promise.all([
    '/node_modules/.vite/deps/react.js','/node_modules/.vite/deps/react-dom_client.js',
    '/node_modules/.vite/deps/react-dom.js','/src/components/ai/AiTutorSession.tsx',
    '/src/components/TextSizeControl.tsx','/src/data/gasLoader.ts','/src/utils/soundManager.ts',
  ].map(loadModule));
  await Promise.all([...new Set(components)].map(c=>loadModule('/src/components/modes/'+c+'Quiz.tsx')));
  for(const sheet of ['themes','theme-learning','theme-quiz','quiz-fit']) await loadModule('/src/styles/'+sheet+'.css');
  await loadModule('/src/App.css');
  const flushSync=dom.flushSync||dom.default.flushSync;
  const h=React.createElement, root=(client.createRoot||client.default.createRoot)(document.querySelector('#root'));
  setSoundSet(0);
  const C=await data.loadCompoundsFromGAS('organic');
  const R=await data.loadReactionsFromGAS('organic');
  const I=await data.loadInorganicReactionsNewFromGAS();
  const E=[...await data.loadExperimentsFromGAS('organic'),...await data.loadExperimentsFromGAS('inorganic')];
  const classes=await Promise.all(components.map(async c=>(await loadModule('/src/components/modes/'+c+'Quiz.tsx'))[c.split('/').pop()+'Quiz']));
  const wait=async (test,where)=>{
    const start=performance.now();
    while(!test()){if(performance.now()-start>12000)throw Error(where);await new Promise(ok=>setTimeout(ok,4))}
  };
  const one=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s));
  const txt=s=>one(s)?.textContent.trim();
  const norm=s=>s?.replace(/\^(?:\{(\d*[+−-])\}|(\d*[+−-]))/gu,(_,a,b)=>a||b).normalize('NFKC').replace(/[\s✓✗]/g,'').replaceAll('−','-');
  const selector='.option-button,.option-button-structure,.option-button-compact';
  const selected='button.selected';
  const snap=()=>all(selector).map(b=>{const r=b.getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(Math.round)}).flat().join(',');
  let serial=0;
  window.testOne=async ({item,mode,send,wrongIndex})=>{
    const {key,correct,choices,point}=item;
    const [category,which,id]=key.split(':');
    const assert=(yes,label)=>{if(!yes)throw Error(key+' '+wrongIndex+' '+label)};
    const ck=C.find(c=>c.id===id);
    const row=E.find(e=>e.questionId===id);
    const rx=R.findIndex(q=>q.questionId===id);
    const settings=rx<0 ? {questionCountMode:'all'}:{questionCountMode:'batch-10', startIndex:rx+1};
    const props={category, onBack:()=>{}, compounds:ck?[ck]:C, allCompounds:C,
      choicePool:category==='organic'?C:I, experiments:[row], reactions:I.filter(q=>q.id===id), quizSettings:settings};
    const view=h(classes[mode-1],props);
    flushSync(()=>root.render(h(React.Fragment,null,h(TextSizeControl),h('div',{className:'App'},
      h(AiTutorSession,{key:++serial},view)))));
    await wait(()=>one(selector)&&!one('.study-result'),'load '+key);
    const buttons=all(selector);
    assert(buttons.length===choices.length+1,'count');
    const unit=mode===5&&{'org-r-024':'–CH₂–CH(CH₃)–','org-r-025':'–CH₂–CHCl–','org-r-026':'–CH₂–CH(C₆H₅)–'}[id];
    const coefficient=mode===8&&correct.match(/^H⁺の係数 (\d+)$/u)?.[1];
    const picked=choices[wrongIndex], display=s=>unit&&s===correct?unit:s.replace(/^糖鎖をもたない高分子・/u,'')
      .replace(/^付加重合（(–.+–)）$/u,'$1').replace(/^H⁺の係数 /u,'');
    // Compare actual atom positions and labels, without assuming a shuffle order.
    const diagram=mode===2?C.find(c=>c.name===picked.text)?.structure:null;
    const atoms=diagram?.atoms.filter(a=>a.element!=='*').map(a=>[a.x,a.y,a.element].join(' ')).sort().join('/');
    const index=mode===2?buttons.findIndex(b=>Array.from(b.querySelectorAll('svg g > circle')).map(p=>
      [+p.getAttribute('cx'),+p.getAttribute('cy'),p.nextElementSibling.textContent.replace(/^CH$/,'C')].join(' ')).sort().join('/')===atoms):buttons.findIndex(b=>norm(b.textContent)===norm(display(picked.text)));
    assert(index>=0,'missing '+picked.text);
    const coefficientBox=()=>{
      const box=one('.missing-coefficient b'), range=document.createRange();
      range.selectNodeContents(box);
      const r=box.getBoundingClientRect(), text=range.getBoundingClientRect();
      assert(range.getClientRects().length===1 && text.left>=r.left && text.right<=r.right &&
        box.scrollHeight<=box.clientHeight+1 && box.scrollWidth<=box.clientWidth+1,'coefficient must fit on one line');
      return [r.left,r.top,r.width,r.height].map(Math.round).join(',');
    };
    const blank=coefficient?coefficientBox():null;
    if(coefficient){
      assert(txt('.missing-coefficient b')==='?','mask');
      assert(!all('.reaction-terms annotation').some(a=>a.textContent.includes(coefficient+'H^+')),'hidden coefficient');
    }
    if(unit)assert(!one('.product-block svg')&&txt('.product-block .name-box')==='?','hidden repeat unit');
    if(mode===3&&[60,61,62,63,64,65,66,67,68,69,70,79].includes(+id))assert(!one('.question-name-area'),'hidden name');
    const before=snap();
    flushSync(()=>buttons[index].click());
    await wait(()=>one('.study-result'), 'grade '+key);
    assert(one('.ai-tutor')?.dataset.questionId===id,'id');
    assert(one('.result-incorrect')&&one(selected)===buttons[index]&&one('.correct'),'grade');
    assert(snap()===before,'choice shift');
    if(mode===2) {
      flushSync(()=>one('.show-names-button').click());
      assert(txt('.selected .option-compound-name-hint')===picked.text,'diagram');
      assert(txt('.correct .option-compound-name-hint')===correct,'correct diagram');
      flushSync(()=>one('.show-names-button').click());
    } else assert(norm(txt('button.correct'))===norm(display(correct)), 'correct choice');
    if(coefficient){
      assert(txt('.missing-coefficient b')===coefficient,'reveal');
      assert(coefficientBox()===blank,'coefficient moved');
    }
    if(unit)assert(one('.product-block svg'),'product not revealed');
    const feedback=()=>norm(txt('.learning-point p'));
    assert(feedback()===norm(picked.reason),'reason '+txt('.learning-point p'));
    assert(!one('.ai-tutor-body'),'unexpected request');
    const edge=()=>Math.max(...all('.learning-point,.next-button-mobile,.next-button-inline').map(b=>Math.ceil(b.getBoundingClientRect().bottom)));
    const checkLinks=()=>{
      const visible=all('.point-switch button, .equation-toggle, .learning-point p, .ai-tutor-toggle, .next-button-mobile, .next-button-inline, .show-names-button');
      for (const [i,el] of visible.entries()){
        const a=el.getBoundingClientRect();
        assert(a.width>0 && a.height>0 && el.scrollWidth<=el.clientWidth+2,el.className+' clipped');
        for(const next of visible.slice(i+1)){
          const b=next.getBoundingClientRect();
          assert(a.right<=b.left+1||a.left>=b.right-1||a.bottom<=b.top+1||a.top>=b.bottom-1,el.className+' overlaps '+next.className);
        }
      }
      assert((mode>=7&&mode<=9)===!!one('.equation-toggle'),'detail control');
    };
    checkLinks();
    const end=edge();
    const toggles=all('.point-switch button');
    assert(toggles.length===2&&toggles[0].getAttribute('aria-pressed')==='true','first tab');
    flushSync(()=>toggles[1].click());
    assert(feedback()===norm(point)&&snap()===before,'review '+feedback()+' wanted '+norm(point));
    checkLinks();
    const reviewEdge=edge();
    flushSync(()=>toggles[0].click());
    assert(feedback()===norm(picked.reason)&&snap()===before,'second toggle');
    assert(one('.ai-tutor')?.dataset.questionId===id&&!one('.ai-tutor-body'),'advance');
    if(coefficient) {
      flushSync(()=>one('.equation-toggle').click());
      const full=all('.inorganic-detail .katex annotation').map(a=>a.textContent).join('');
      assert(full.includes(coefficient+'H^+')&&!full.includes('?H^+'),'solved equation');
      flushSync(()=>one('.equation-toggle').click());
    }
    if(send){
      const number=window.testPosts.length;
      flushSync(()=>one('.ai-tutor-toggle').click());
      flushSync(()=>one('.ai-tutor-actions button').click());
      await wait(()=>one('.ai-tutor-reply')||one('.ai-tutor-error'),'mock tutor '+key);
      assert(!one('.ai-tutor-error'),'mock request');
      await wait(()=>window.testPosts.length===number+3,'log '+key);
      const [session,answer,log]=window.testPosts.slice(number);
      assert(session.operation==='session'&&answer.operation==='answer'&&log.operation==='log','log order');
      assert(log.requestId===answer.requestId&&answer.selected===picked.text&&answer.signature===item.signature,'signature');
      assert(answer.id===id&&answer.mode===which&&answer.category===category,'question mismatch');
      assert(!document.body.innerText.includes('AI'),'forbidden text');
    }
    return [end,reviewEdge,document.documentElement.scrollWidth,scrollY,visualViewport.scale];
  };
}
(async()=>{
  const {details}=await import('./validate-teaching.mjs');
  const {loadTutorBank}=await import('../server/ai-tutor-bank.mjs');
  const {questions}=loadTutorBank();
  const width=Number(process.env.QA_WIDTH||390),height=Number(process.env.QA_HEIGHT||844);
  const b=await chromium.launch({channel:'chrome',headless:true});
  try {
    const p=await b.newPage({viewport:{width,height},locale:'ja-JP',serviceWorkers:'block'});
    const errors=[],fit=[],seen=new Set();
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error') errors.push(m.text().slice(0,180))});
    await p.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      if(req.method()==='GET'&&u.origin===app.origin&&!u.pathname.startsWith('/api/'))return route.continue();
      if(req.method()==='GET'&&u.hostname.startsWith('fonts.'))return route.fulfill({contentType:'text/css',body:''});
      errors.push('Unexpected request '+req.method()+' '+u.hostname);return route.abort();
    });
    await p.addInitScript(f=>{
      window.testPosts=[];
      localStorage.setItem('chem.users',JSON.stringify([{userKey:'qa',displayName:'試験',isPublic:false,createdAt:1}]));
      localStorage.setItem('chem.activeUser','qa');
      const get=window.fetch;
      window.fetch=async(url,init)=>{
        const u=new URL(url.toString(),location.href);
        if(u.origin===location.origin)return get(url,init);
        if(u.hostname!=='script.google.com')throw Error('Unexpected destination');
        const reply=body=>new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});
        if(init?.method!=='POST')return reply(f[u.searchParams.get('type')] ? {csv:f[u.searchParams.get('type')]}:[]);
        const q=JSON.parse(init.body);
        window.testPosts.push(q);
        if(q.operation==='session')return reply({token:'test',bankVersion:'fixture'});
        if(q.operation==='log')return reply({logged:true});
        if(q.operation!=='answer')throw Error('Unexpected post');
        return reply({requestId:q.requestId,bankVersion:'fixture',budget:{questionUsed:1,sessionUsed:1},
          reply:{status:'ok',conclusion:'テスト用の回答',distinction:'区別',checkQuestion:'確認'}});
      };
    },fixtures);
    // Keep Vite's React preamble. Replace only the app's entry point in the isolated page.
    await p.route('**/src/main.tsx*',r=>r.fulfill({contentType:'application/javascript',body:'window.testMountReady=true;'}));
    await p.goto(app.href);
    await p.waitForFunction(()=>window.testMountReady);
    await p.evaluate(exercise,{components});
    let wrong=0, checks=0;
    for(let m=1;m<=10;m++){
      if(process.env.QA_MODES&&!process.env.QA_MODES.split(',').includes(String(m)))continue;
      const rows=details.filter(q=>q.key.startsWith((m>6?'inorganic:':'organic:')+names[m-1]+':'));
      for(const item of rows){
        item.signature=questions.get(item.key).signature;
        if(process.env.QA_SAMPLE&&item!==rows[0]&&!/:(10|60|70|79|org-r-024|org-r-018|inorg-061|inorg-073|inorg-095)$/.test(item.key))continue;
        for(let w=0;w<item.choices.length;w++){
          const [end,review,wide,y,z]=await p.evaluate(o=>window.testOne(o),{item,mode:m,send:w===0,wrongIndex:w});
          if(end>height+1||review>height+1||wide>width+1||y!==0||z!==1)fit.push({key:item.key,w,end,review,wide,y,z});
          if(w===0)checks++;
          wrong++;seen.add(item.key);
        }
      }
      if(fit.length)console.log('LATEST_FIT',JSON.stringify(fit.slice(-4)));
      console.log('MODE',m,'graded',seen.size,'wrong',wrong,'fit',fit.length);
    }
    const sent=await p.evaluate(()=>window.testPosts.length);
    assert.equal(sent,3*checks);
    if(!process.env.QA_MODES&&!process.env.QA_SAMPLE){assert.equal(wrong,1878);assert.equal(checks,639);}
    assert.deepEqual(errors.slice(0,5),[]);
    if(fit.length)console.log('FIT_DETAILS',JSON.stringify(fit.slice(0,30)));
    assert.equal(fit.length,0);
    console.log('ANSWER_FEEDBACK_PASS',{checks,wrong,intercepted:sent,width,height});
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exit(1)});
