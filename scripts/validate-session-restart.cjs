// Run with APP_URL=http://127.0.0.1:5173/ and PLAYWRIGHT_MODULE set to Playwright.
// Exercise real summary actions. Use a fresh local browser context and block all external I/O.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const app = new URL(process.env.APP_URL || 'http://127.0.0.1:5173/');
assert(['127.0.0.1','localhost'].includes(app.hostname));

const fixtures = {};
for (const name of ['compounds','reactions','experiments','inorganic']) {
  const rows = JSON.parse(fs.readFileSync('learning/' + name + '.json', 'utf8'));
  const keys = name === 'experiments'
    ? ['question','1','2','3','4','answer','explanation','question_id','category','unit']
    : Object.keys(rows[0]);
  const csv = [keys,...rows.map(row => keys.map(k => row[k] ?? ''))]
    .map(row => row.map(v => '"' + String(v).replaceAll('"','""') + '"').join(',')).join('\r\n');
  fixtures[({experiments:'experiment',inorganic:'inorganic-new'})[name] || name] = {csv};
}
async function run(browser, mode) {
  const page = await browser.newPage({ viewport:{width:390,height:844}, serviceWorkers:'block' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') return route.fulfill({json:{ok:true}});
    if (url.origin === app.origin) return route.continue();
    if (url.hostname.startsWith('fonts.')) return route.fulfill({contentType:'text/css',body:''});
    return route.fulfill({json:fixtures[url.searchParams.get('type')] || []});
  });
  await page.addInitScript(() => {
    localStorage.setItem('chem.users',JSON.stringify([{userKey:'check',displayName:'動作確認',isPublic:false,createdAt:1}]));
    localStorage.setItem('chem.activeUser','check');
    localStorage.setItem('chem.questionLogs',JSON.stringify([{questionId:'existing',userKey:'check'}]));
  });
  try {
    await page.goto(app.href);
    await page.locator(mode <= 6 ? '[data-subject=organic]' : '[data-subject=inorganic]').click();
    await page.locator('.mode-grid .mode-button').nth(mode <= 6 ? mode-1 : mode-7).click();
    if (mode >= 7 && mode <= 9) await page.locator('.learning-start:enabled').click();
    else {
      await page.locator('.order-toggle-button').first().click();
      await page.locator('.start-index-button').first().click();
    }
    const choices = '.option-button,.option-button-compact,.option-button-structure';
    const next = '.next-button-mobile,.next-button-inline';
    const progress = page.locator('.progress-text');
    const grade = async () => {
      await page.locator(choices).first().waitFor();
      if (mode > 5) await page.waitForTimeout(330);
      await page.locator(choices).first().evaluate(button => button.click());
      await page.locator('.study-result').waitFor();
    };
    const logs = () => page.evaluate(() => ({
      answers:JSON.parse(localStorage.getItem('chem.questionLogs') || '[]'),
      sessions:JSON.parse(localStorage.getItem('chem.sessionLogs') || '[]'),
    }));
    if (mode === 1) {
      await grade();
      await page.locator('.quiz-header .reset-button').click();
      await page.locator('.study-result').waitFor({state:'detached'});
    }
    let count = 0;
    const problems = [];
    for (const action of ['start','restart',...((mode===4 || mode===5) ? ['next'] : [])]) {
      if (action !== 'start') {
        await page.locator('.summary-button.'+action).click();
        await page.locator('.quiz-summary-overlay').waitFor({state:'detached'});
      }
      await page.locator(choices).first().waitFor();
      const total = Number((await progress.innerText()).split('/').at(-1).trim());
      assert(total > 0 && total <= 20);
      for (let n=1; n<=total; n++) {
        assert.equal((await progress.innerText()).replace(/\s/g,''),'問題'+n+'/'+total);
        await grade();
        if (mode>5) await page.waitForTimeout(170);
        await page.locator(next).first().evaluate(button => button.click());
        await page.locator('.study-result').waitFor({state:'detached'});
        if (mode<=5) await page.waitForTimeout(315);
      }
      await page.locator('.quiz-summary-overlay').waitFor();
      const {answers,sessions} = await logs();
      count += total;
      assert.equal(answers[0].questionId,'existing');
      assert.equal(sessions.at(-1).totalCount,total);
      assert.equal(sessions.reduce((sum,s)=>sum+s.totalCount,0),count);
      if (answers.length !== count+1) problems.push([action,count,answers.length-1]);
    }
    assert.deepEqual(problems, [],'mode '+mode+' action/expected/actual '+JSON.stringify(problems));
    assert.deepEqual(errors,[]);
    console.log('RESTART_PASS', mode, count);
  } finally {await page.close();}
}
(async()=>{
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const modes = process.argv.slice(2).map(Number);
    const cases = modes.length ? modes : [1,2,3,4,5,6,7,8,9,10];
    const failures=[];
    for(let i=0;i<cases.length;i+=2) {
      await Promise.all(cases.slice(i,i+2).map(async n=>{
        try {await run(browser,n);} catch(e){failures.push(n);console.error('FAIL',n,e.message.slice(0,215));}
      }));
    }
    assert.deepEqual(failures,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
