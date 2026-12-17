// Run on localhost with Vite or its preview build. No live GETs or record writes.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const base = process.env.APP_URL || 'http://127.0.0.1:5173/';
const origin = new URL(base);
assert(['localhost', '127.0.0.1'].includes(origin.hostname), 'Use a local app URL');
const read = name => JSON.parse(fs.readFileSync('learning/' + name + '.json', 'utf8'));
const compounds = read('compounds');
const reactions = read('reactions');
const fixtures = {};
for (const [name, rows] of Object.entries({ compounds, reactions })) {
  const keys = Object.keys(rows[0]);
  const csv = [keys, ...rows.map(row => keys.map(k => row[k] ?? ''))]
    .map(row => row.map(v => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\r\n');
  fixtures[name] = { csv };
}
const active = reactions.filter(q => q.learning_status === '使用');
const normalize = text => text.replace(/[\s✓✗]/g, '');
const modes = ['', '①', '②', '③', '④', '⑤'];
const selectors = ['', '.option-button', '.option-button-structure', '.option-button-compact', '.option-button', '.option-button'];

// Match unlabeled SVG options to the chemistry rows using the actual atom positions.
function fingerprint(row) {
  const atoms = JSON.parse(row.atoms);
  const bonds = JSON.parse(row.bonds);
  const orders = { single: 1, double: 2, triple: 3 };
  return atoms.filter(a => a.element !== '*').map(a => {
    const valence = bonds.filter(b => [b.from, b.to].includes(a.id))
      .reduce((n, b) => n + orders[b.type], 0);
    return [a.x, a.y, a.element === 'C' && valence === 3 ? 'CH' : a.element].join(' ');
  }).sort().join('/');
}
const names = new Map(compounds.map(row => [fingerprint(row), row.name]));
assert.equal(names.size, compounds.length);
const byId = new Map(compounds.map(row => [row.id, row.name]));

async function drawings(page) {
  const diagrams = await page.locator('.structure-viewer svg').evaluateAll(list => list.map(svg =>
    Array.from(svg.querySelectorAll('g > circle')).map(c =>
      [c.getAttribute('cx'), c.getAttribute('cy'), c.nextElementSibling.textContent].join(' ')
    ).sort().join('/')
  ));
  return diagrams.map(key => names.get(key) ||
    (key === '-90 0 O/0 0 C/90 0 O' ? '二酸化炭素' : 'unknown'));
}

async function checkLayout(page, label) {
  const issues = await page.evaluate(() => {
    const problems = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) problems.push('page');
    for (const e of document.querySelectorAll('.structure-viewer, .reaction-equation-area, .option-button, .option-button-compact, .option-button-structure, .name-box, .reagent-box')) {
      const box = e.getBoundingClientRect();
      if (box.left < -2 || box.right > innerWidth + 2 || e.scrollWidth > e.clientWidth + 2) problems.push(e.className);
      const svg = e.querySelector(':scope > svg')?.getBoundingClientRect();
      if (svg && (!svg.width || !svg.height || svg.top < box.top - 1 || svg.bottom > box.bottom + 1)) problems.push('SVG outside its box');
    }
    return problems;
  });
  assert.deepEqual(issues, [], label);
}

async function run(browser, mode, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: width < 768, hasTouch: width < 768 });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('chem.users', JSON.stringify([{ userKey: 'qa-organic', displayName: '検証', isPublic: false, createdAt: 1 }]));
    localStorage.setItem('chem.activeUser', 'qa-organic');
  });
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') return route.fulfill({ status: 200, json: { ok: true } });
    if (url.origin === origin.origin) return route.continue();
    return route.fulfill({ status: 200, json: fixtures[url.searchParams.get('type')] || [] });
  });
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  await page.goto(base);
  await page.getByRole('group', { name: '文字の大きさ' }).getByRole('button', { name: '大', exact: true }).click();
  await button(/^有機化学/).click();
  await button(new RegExp('^' + modes[mode])).click();
  await button('Sequential').click();
  await button('All Questions').click();
  await button('ALL').click();

  const rows = mode <= 3 ? compounds : active;
  const selector = selectors[mode];
  const options = page.locator(selector);
  for (const [index, row] of rows.entries()) {
    const label = modes[mode] + ' ' + (row.id || row.question_id);
    await options.first().waitFor();
    assert.match(await page.locator('.progress-text').innerText(), new RegExp((index + 1) + ' / ' + rows.length + '$'));
    const diagrams = await drawings(page);
    const unit = {'org-r-024':'–CH₂–CH(CH₃)–','org-r-025':'–CH₂–CHCl–','org-r-026':'–CH₂–CH(C₆H₅)–'}[row.question_id];
    const condition = unit ? '付加重合' : row.reagent;
    const answer = ['', row.name, row.name, row.type?.replace(/^糖鎖をもたない高分子・/, ''), row.to, unit || row.reagent][mode];
    const items = mode === 2 ? diagrams : await options.allTextContents();
    const correct = items.findIndex(s => normalize(s) === normalize(answer));
    assert(correct >= 0 && new Set(items).size === items.length, label);
    if (mode === 2) {
      assert((await page.locator('.question-name-area').innerText()).includes(row.name), label);
      const expected = [row.name, ...JSON.parse(row.choice_ids_json).map(id => byId.get(id))];
      assert.deepEqual([...items].sort(), expected.sort(), label);
    } else if (mode <= 3) assert.deepEqual(diagrams, [row.name], label);
    else {
      assert.equal((await page.locator('.reactant-block .name-box').innerText()).trim(), row.from, label);
      assert.equal((await page.locator('.product-block .name-box').innerText()).trim(), mode === 4 || unit ? '?' : row.to, label);
      assert.equal(normalize(await page.locator('.reagent-box').innerText()), mode === 4 || unit ? normalize(condition) : '?', label);
      if (unit) assert.deepEqual(diagrams, [row.from], label);
    }
    await checkLayout(page, label);
    const right = index % 2 === 0;
    await options.nth(right ? correct : (correct + 1) % items.length).click();
    await page.getByText('覚えるポイント', { exact: true }).waitFor();
    await page.locator(right ? '.result-correct' : '.result-incorrect').waitFor();
    assert.equal(await page.locator(selector + '.correct').count(), 1, label);
    if (mode === 2) {
      await button('Show Names').click();
      assert.equal((await page.locator(selector + '.correct .option-compound-name-hint').innerText()).trim(), row.name, label);
      assert.deepEqual(await page.locator('.option-compound-name-hint').allTextContents(), diagrams, label);
    } else assert.equal(normalize(await page.locator(selector + '.correct').innerText()), normalize(answer), label);
    if (mode > 3) {
      assert.equal((await page.locator('.product-block .name-box').innerText()).trim(), row.to, label);
      assert.equal(normalize(await page.locator('.reagent-box').innerText()), normalize(condition), label);
      const observation = row.to === '紫色になる';
      assert.deepEqual(await drawings(page), observation ? [row.from] : [row.from, row.to], label);
      if (observation) assert.equal(await page.locator('.product-block .label').innerText(), '観察結果');
      if (row.to === '二酸化炭素') assert.equal(await page.locator('.product-block svg line').count(), 4);
    }
    // Wait for the correct pulse or incorrect shake to settle before measuring.
    await page.waitForTimeout(550);
    await checkLayout(page, label);
    await page.locator('.next-button-mobile').click();
    await page.waitForTimeout(350);
  }
  await page.locator('.quiz-summary-overlay').waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('chem.sessionLogs') || '[]'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].totalCount, rows.length);
  assert.equal(saved[0].correctCount, Math.ceil(rows.length / 2));
  assert.equal(saved[0].category, 'organic');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('ORGANIC_ALL_PASS', mode, width, rows.length);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const requested = process.argv.slice(2).map(Number);
    for (const mode of requested.length ? requested : [1, 2, 3, 4, 5]) {
      assert(Number.isInteger(mode) && mode >= 1 && mode <= 5);
      await run(browser, mode, Number(process.env.QA_WIDTH || 320));
    }
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
