// Run against localhost (npm run dev) or PREVIEW=/absolute/file.html.
// Isolated Chrome profile. No access to a live app, user data, audio output or GAS.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const offline = !!process.env.PREVIEW;
const target = offline ? pathToFileURL(resolve(process.env.PREVIEW))
  : new URL(process.env.APP_URL || 'http://127.0.0.1:5173/');
if (!offline) {
  assert(['127.0.0.1', 'localhost'].includes(target.hostname));
  target.searchParams.set('aiMock', '1');
}
const fixtures = {};
for (const name of ['inorganic', 'compounds', 'reactions', 'experiments']) {
  const data = JSON.parse(readFileSync('learning/' + name + '.json', 'utf8'));
  const keys = name === 'experiments'
    ? ['question','1','2','3','4','answer','explanation','question_id','category','unit']
    : Object.keys(data[0]);
  const csv = [keys, ...data.map(row => keys.map(key => row[key] ?? ''))]
    .map(row => row.map(x => '"' + String(x).replaceAll('"', '""') + '"').join(',')).join('\n');
  const type = { inorganic: 'inorganic-new', experiments: 'experiment' }[name] || name;
  fixtures[type] = { csv };
}
const key = (offline ? 'preview.' : '') + 'chem.theme.v1';
const select = '.theme-control select';
const options = '.option-button,.option-button-structure,.option-button-compact';
const next = '.next-button-mobile,.next-button-inline';
const themes = ['classic', 'white', 'navy'];
const failures = [], blocked = [], posts = [];
let checks = 0;
const testLabel = offline ? 'offline' : 'localhost';

async function open(browser, storage = 'normal') {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce', locale: 'ja-JP', serviceWorkers: 'block' });
  p.setDefaultTimeout(12000);
  p.on('pageerror', e => failures.push(e.message));
  p.on('console', msg => {
    if (msg.type() === 'error') failures.push(msg.text().slice(0, 140));
  });
  await p.route('**/*', route => {
    const req = route.request();
    const u = new URL(req.url());
    if (offline && u.protocol === 'file:' && u.pathname === target.pathname) return route.continue();
    if (!offline && u.origin === target.origin && req.method() === 'GET' && !u.pathname.startsWith('/api/')) {
      return route.continue();
    }
    if (!offline && u.hostname.startsWith('fonts.')) return route.fulfill({contentType: 'text/css', body: ''});
    if (!offline && u.hostname === 'script.google.com') {
      if (req.method() === 'GET') return route.fulfill({json: fixtures[u.searchParams.get('type')] || []});
      posts.push(req.method());
      return route.fulfill({ json: {} });
    }
    blocked.push(u.origin);
    return route.abort();
  });
  await p.addInitScript(({ offline, storage, key }) => {
    if (!offline && !localStorage.getItem('chem.users')) {
      localStorage.setItem('chem.users', JSON.stringify([{userKey:'sample',displayName:'体験用',isPublic:false,createdAt:1}]));
      localStorage.setItem('chem.activeUser','sample');
    }
    if (storage === 'invalid') localStorage.setItem(key,'invalid');
    if (storage === 'denied') {
      for (const action of ['getItem', 'setItem']) {
        const original = Storage.prototype[action];
        Storage.prototype[action] = function (name, ...args) {
          if (name === key) throw new DOMException('Test only', 'SecurityError');
          return original.call(this, name, ...args);
        };
      }
    }
  }, { offline, storage, key });
  await p.goto(target.href);
  await p.waitForSelector('.category-selector');
  return p;
}

async function choose(p, theme) {
  await p.locator(select).selectOption(theme);
  await p.waitForFunction(id => (document.documentElement.dataset.theme || 'classic') === id, theme);
  assert.equal(await p.locator(select).inputValue(), theme);
}
async function resize(p, width, height, size) {
  await p.setViewportSize({width, height});
  await p.locator('.text-size-options button').nth(size).click();
  await p.waitForFunction(i => document.documentElement.dataset.textSize === ['sm','md','lg'][i], size);
}
async function layout(p, state) {
  const problems = await p.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const issues = [];
    const rect = el => el.getBoundingClientRect();
    const visible = el => el && !!el.getClientRects().length && rect(el).width > 0 && rect(el).height > 0;
    const overlap = (a,b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth + 1 || !document.querySelector('.App')?.innerText.trim()) issues.push('page');
    const toolbar = [...document.querySelectorAll('.theme-control,.text-size-options,.text-size-label,.sound-selector-toggle')].filter(visible);
    for (const [i, a] of toolbar.entries()) {
      for (const b of toolbar.slice(i+1)) if (overlap(rect(a),rect(b))) issues.push(a.className + ' overlaps ' + b.className);
    }
    const controls = document.querySelectorAll('button,select,.learning-records>summary,.quiz-header h1,.question-text-inline,.category-title,.category-subtitle,.subject-arrow,.structure-viewer svg,.score-display');
    for (const el of controls) {
      if (!visible(el) || el.closest('.ranking-scroll-container, .katex')) continue;
      const r = rect(el);
      const name = el.className?.baseVal || el.className || el.tagName;
      if (r.left < -1 || r.right > innerWidth + 1) issues.push(name + ' outside ' + Math.round(r.left) + '..' + Math.round(r.right));
      if (el.matches('button,summary') && (el.scrollWidth > el.clientWidth + 3 || el.scrollHeight > el.clientHeight + 3)) {
        issues.push(name + ' clipped ' + [el.scrollWidth,el.clientWidth,el.scrollHeight,el.clientHeight].join('/'));
      }
    }
    if (root.dataset.theme) {
      for (const el of document.querySelectorAll('.category-button')) {
        const arrow = el.querySelector('.subject-arrow');
        for (const child of el.querySelectorAll('.category-title,.category-subtitle')) {
          if (overlap(rect(arrow), rect(child))) issues.push('arrow covers category');
        }
      }
      for (const line of document.querySelectorAll('.structure-viewer line,.structure-viewer path')) {
        if (getComputedStyle(line).stroke !== (root.dataset.theme === 'white' ? 'rgb(20, 33, 32)' : 'rgb(255, 255, 255)')) {
          issues.push('bond contrast');
          break;
        }
      }
    }
    if (/\b(?:OpenAI|AI)\b/.test(document.body.innerText)) issues.push('internal label');
    return issues.length ? [innerWidth,root.dataset.theme||'classic',root.dataset.textSize,...issues] : [];
  });
  ++checks;
  if (problems.length) failures.push([state,...problems]);
}

async function testSettings(b) {
  const p = await open(b);
  const field = p.getByRole('combobox', {name:'テーマ'});
  assert.equal(await field.inputValue(), 'classic');
  assert.deepEqual(await field.locator('option').allTextContents(), ['クラシック','ホワイト','ネイビー']);
  const original = await p.locator('.category-button').first().evaluate(e => getComputedStyle(e).backgroundColor);
  assert.equal(original,'rgb(51, 39, 31)');
  const otherSettings = () => p.evaluate(key => JSON.stringify(Object.entries(localStorage).filter(([k]) => k !== key)), key);
  const before = await otherSettings();
  await choose(p, 'navy');
  assert.equal(await otherSettings(), before);
  await p.reload();
  await p.waitForSelector('.category-grid');
  assert.equal(await field.inputValue(), 'navy');
  await choose(p,'classic');
  assert.equal(await p.locator('.category-button').first().evaluate(e => getComputedStyle(e).backgroundColor), original);
  await p.locator('.learning-records>summary').click();
  await choose(p, 'white');
  await p.waitForSelector('.stats-name');
  await layout(p, 'records');
  await p.locator('.learning-records>summary').click();
  await p.locator('.logout-button').click();
  await p.waitForSelector('.user-manager');
  await choose(p,'navy');
  await layout(p,'users');
  await p.locator('.create-new-button').click();
  await p.locator('.form-group input[type=text]').first().fill('test');
  await choose(p,'white');
  assert.equal(await p.locator('.form-group input[type=text]').first().inputValue(), 'test');
  await layout(p, 'form');
  await p.locator('.cancel-button').click();
  await p.locator('.select-button').first().click();
  await p.waitForSelector('.category-grid');
  for (const mode of themes) {
    await choose(p, mode);
    for (const [w,h] of [[320,740],[361,770],[390,844],[425,813],[480,830],[568,320],[720,920],[768,1024],[844,390],[1280,900],[1586,992]]) {
      for (const size of [0,1,2]) {
        await resize(p,w,h,size);
        await layout(p,'home');
      }
      if (mode!=='classic') {
        await p.click('.sound-selector-toggle');
        await layout(p,'sound');
        await p.locator('.sound-selector-button').nth(2).click();
        await layout(p,'sound-on');
        await p.click('.sound-selector-toggle');
        await p.locator('.sound-selector-button').first().click();
      }
    }
  }
  await p.close();
  for (const condition of ['invalid','denied']) {
    const page = await open(b,condition);
    assert.equal(await page.locator(select).inputValue(),'classic');
    await choose(page,'white');
    await page.close();
  }
  console.log('SETTINGS_PASS', testLabel, 'screens', checks, 'issues', failures.slice(0, 7));
}

async function openQuiz(p, category, index) {
  await p.locator('[data-subject=' + category + ']').click();
  await p.locator('.mode-grid .mode-button').first().waitFor();
  await layout(p,'modes');
  await p.locator('.mode-grid .mode-button').nth(index).click();
  if (category === 'inorganic' && index < 3) {
    await p.waitForSelector('.learning-start:enabled');
    const initial = p.locator('.learning-unit-list button:enabled').first();
    assert.equal(await initial.getAttribute('aria-pressed'),'true');
    const text = await p.locator('.learning-start').innerText();
    assert.equal(text, [6,8,6][index] + '問を始める');
    await layout(p,'units');
    await p.locator('.learning-start').click();
  } else {
    await p.locator('.order-toggle-button').first().click();
    await layout(p,'ranges');
    await p.locator('.start-index-button').first().click();
  }
  await p.locator(options).first().waitFor();
  assert.equal(await p.evaluate(() => window.scrollY),0,'header hidden');
}

async function snapshot(p) {
  return p.evaluate(sel => {
    const quiz = document.querySelector('.quiz-container');
    return {
      status: quiz.querySelector('.progress-text')?.textContent,
      score: quiz.querySelector('.score-display')?.textContent,
      prompt: quiz.querySelector('.question-header,.question-section,.question-area,.reaction-question-line')?.textContent,
      diagrams: [...quiz.querySelectorAll('.structure-viewer svg')].map(el => el.innerHTML),
      choices: [...quiz.querySelectorAll(sel)].map(el => [el.textContent,el.className,el.disabled]),
    };
  }, options);
}
async function sameQuiz(p, theme, stage) {
  const before = await snapshot(p);
  const handle = await p.locator(options).first().elementHandle();
  await choose(p,theme);
  assert(await handle.evaluate(el=>el.isConnected), stage + ' reset');
  assert.deepEqual(await snapshot(p),before,stage + ' modified question');
  await layout(p,stage);
}
async function testModes(b) {
  const p = await open(b);
  for (const category of ['organic','inorganic']) {
    for (let i = 0; i < (category==='organic'?6:4); i++) {
      const mode = category + (i+1);
      const initial = i%2?'navy':'white';
      const alternate = i%2?'white':'navy';
      await choose(p,initial);
      await resize(p,320,740,2);
      await openQuiz(p,category,i);
      const total = await p.locator(options).count();
      assert(total>=2 && total<=4,mode+' option count '+total);
      await layout(p,mode);
      if (category==='inorganic' && i<3 && await p.locator('.question-text button').count()) {
        await p.locator('.question-text button').click();
        await p.waitForSelector('.question-text .katex');
      }
      await sameQuiz(p,alternate,mode+' alternate');
      await sameQuiz(p,'classic',mode+' classic');
      await sameQuiz(p,initial,mode+' initial');
      for (const [w,h,size] of [[844,390,0],[1280,900,1],[390,844,1]]) {
        await resize(p,w,h,size);
        await layout(p,mode);
      }
      if(category==='organic' && i===0) await p.getByRole('button',{name:'メタン',exact:true}).click();
      else await p.locator(options).first().click();
      await p.locator(next).first().waitFor();
      assert.equal(await p.locator('button.correct').count(),1,mode+' correct choice');
      assert.equal(await p.locator('button.selected').count(),1,mode+' selected choice');
      if (category==='organic' && i===0) {
        assert.equal(await p.locator('button.selected.correct').count(),1);
        assert.match(await p.locator('.percentage').first().textContent(),/1\/1/);
      }
      await p.locator('.ai-tutor-toggle').click();
      const count = p.locator('.ai-tutor-count');
      assert.match(await count.innerText(),category==='organic'?/^有機 \d+回 · 通算 \d+回$/:/^無機 \d+回 · 通算 \d+回$/);
      if (i===0 && (offline || await p.locator('.ai-tutor-preview').count())) {
        await p.locator('.ai-tutor-question summary').click();
        await p.locator('.ai-tutor-question textarea').fill('試用');
        await sameQuiz(p,alternate,mode+' tutor');
        assert.equal(await p.locator('.ai-tutor-question textarea').inputValue(),'試用');
        await p.locator('.ai-tutor-question button[type=submit]').click();
        await choose(p,initial);
        await p.waitForSelector('.ai-tutor-reply');
        assert.equal(await p.locator('.ai-tutor-reply').count(),1);
        assert.match(await count.innerText(),/0回 · 通算 0回/);
      }
      // Keep global next-question shortcuts out of settings, even after grading.
      const grade = await snapshot(p);
      await p.locator('.text-size-options button').nth(2).press('Enter');
      await p.locator('.sound-selector-toggle').press('Space');
      await p.waitForSelector('.sound-selector-expanded');
      await p.locator('.sound-selector-toggle').press('Enter');
      assert.deepEqual(await snapshot(p),grade, mode + ' toolbar advanced quiz');
      await resize(p,320,740,2);
      await sameQuiz(p,alternate,mode+' marked');
      assert.equal(await count.isVisible(),true);
      await sameQuiz(p,initial,mode+' result');
      await p.locator(next).first().click();
      await p.waitForFunction(() => /2\s*\//.test(document.querySelector('.progress-text')?.textContent || ''));
      await p.waitForSelector('button[class*=option-button]:enabled');
      assert.equal(await p.locator('button.selected').count(),0);
      await p.locator('.quiz-header .back-button').click();
      await p.waitForSelector('.question-count-selector, .inorganic-learning-selector');
      await p.locator('.header-main-row .back-button, .learning-back').first().click();
      await p.locator('.back-to-category-button').click();
      console.log('MODE_PASS',mode,total);
    }
  }
  if (offline) assert.deepEqual(await p.evaluate(()=>Object.keys(localStorage).sort()), ['preview.chem.textSize.v2',key]);
  await p.close();
}
async function testSummary(b) {
  const p=await open(b);
  await choose(p,'white');
  await resize(p,320,740,2);
  await openQuiz(p,'organic',0);
  const count = posts.length;
  for (let n=1; n<=10; n++) {
    await p.waitForFunction(index=>document.querySelector('.progress-text')?.textContent.includes('問題 '+index+' / '),n);
    const buttons=p.locator('.option-button:enabled');
    if(n===1) await buttons.filter({hasText:'エタン'}).click();
    else await buttons.first().click();
    if(n===1) {
      assert.equal(await p.locator('.incorrect.selected').count(),1);
      await sameQuiz(p,'navy','wrong');
      assert.equal(await p.locator('.correct').innerText().then(x=>x.includes('メタン')),true);
    }
    await p.waitForTimeout(380);
    await p.locator(next).first().click();
  }
  await p.waitForSelector('.quiz-summary-card');
  for (const theme of themes) {
    await choose(p,theme);
    await layout(p,'summary');
    assert(await p.locator('.quiz-summary-card').isVisible());
    assert.match(await p.locator('.quiz-summary-card').innerText(),/\/10/);
  }
  assert.equal(posts.length-count,offline?0:1,'unexpected number of intercepted submissions');
  await p.locator('.summary-button.restart').click();
  await p.locator('.option-button:enabled').first().waitFor();
  assert.match(await p.locator('.progress-text').innerText(),/1\s*\/\s*10/);
  await p.close();
  console.log('SUMMARY_PASS',testLabel);
}


// Optional exhaustive pass. Every eligible question is answered once, and
// both themes are checked before and after the answer on the same DOM nodes.
async function allQuestions(b) {
  assert(offline,'For the exhaustive pass, provide PREVIEW=...html');
  const p = await open(b);
  await choose(p,'white');
  await resize(p,320,800,2);
  const totals = [74,74,74,32,32,78,88,40,66,60];
  let graded = 0;
  for (const [index,expected] of totals.entries()) {
    const category = index<6?'organic':'inorganic';
    const mode = index<6?index:index-6;
    await p.locator('[data-subject='+category+']').click();
    await p.locator('.mode-grid .mode-button').nth(mode).click();
    if (index>=6 && index<9) {
      await p.locator('.learning-mode-list button').last().click();
      await p.locator('.learning-count button').last().click();
      await p.locator('.learning-start:enabled').click();
    } else {
      await p.locator('.order-toggle-button').first().click();
      await p.locator('.mode-selection-container .mode-button').first().click();
      await p.locator('.all-button-large').click();
    }
    const ids = new Set();
    for (let n=1;n<=expected;n++) {
      const label = category + (mode+1) + '/' + n;
      await p.waitForFunction(([n,total])=>document.querySelector('.progress-text')?.textContent
        .replace(/\s/g,'')==='問題'+n+'/'+total,[n,expected]);
      const buttons = p.locator(options);
      const total = await buttons.count();
      assert(total>=2 && total<=4,label);
      const start = n%2?'white':'navy', end = n%2?'navy':'white';
      await choose(p,start);
      await layout(p,label);
      await sameQuiz(p,end,label+' switched');
      // The quiz intentionally ignores accidental double taps for 300 ms.
      await p.waitForTimeout(330);
      await buttons.nth(n%total).click();
      await p.locator('.ai-tutor').waitFor();
      const id = await p.locator('.ai-tutor').getAttribute('data-question-id');
      assert(id && !ids.has(id),label+' duplicate or missing '+id);
      ids.add(id);
      assert.equal(await p.locator('button.correct').count(),1,label);
      assert.equal(await p.locator('button.selected').count(),1,label);
      await layout(p,label+' graded');
      await sameQuiz(p,start,label+' graded switch');
      await p.waitForTimeout(125);
      await p.locator(next).first().click();
      if (n%20 === 0) console.log('CHECKPOINT', label, 'issues', failures.length, failures.slice(0,2));
    }
    await p.waitForSelector('.quiz-summary-card');
    assert.equal(ids.size,expected);
    graded += ids.size;
    console.log('FULL_MODE_PASS',category,mode+1,ids.size,'graded',graded,'issues',failures.length);
    await p.reload();
    await p.waitForSelector('.category-grid');
  }
  assert.equal(graded,618);
  await p.close();
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const groups = process.argv.slice(2);
    for (const [name,run] of Object.entries({settings:testSettings,modes:testModes,summary:testSummary})) {
      if (!groups.length || groups.includes(name)) await run(browser);
    }
    if(groups.includes('all')) await allQuestions(browser);
    console.log(JSON.stringify({testLabel,checks,failures,blocked,intercepted:posts.length}));
    assert.deepEqual(blocked,[]);
    assert.deepEqual(failures,[]);
    console.log('THEMES_PASS',testLabel,checks);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
