// PREVIEW=/absolute/path/to/preview.html node scripts/validate-quiz-fit.cjs
// Exercise actual buttons, SVGs and keyboard focus. Never contact an external service.
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

assert(process.env.PREVIEW, 'Build a local preview and specify PREVIEW');
const file = pathToFileURL(resolve(process.env.PREVIEW)).href;
const choices = '.option-button,.option-button-compact,.option-button-structure';
const next = '.next-button-mobile,.next-button-inline';
const failures = [];

async function enter(p, mode, theme, size, range = 0) {
  await p.goto(file);
  assert.equal(p.url(), file);
  assert.match(await p.title(), /Chemistry Drill/);
  await p.locator('.theme-control select').selectOption(theme);
  await p.locator('.text-size-options button').nth(size).click();
  await p.locator(mode <= 6 ? '[data-subject=organic]' : '[data-subject=inorganic]').click();
  await p.locator('.mode-grid .mode-button').nth(mode <= 6 ? mode - 1 : mode - 7).click();
  if (mode >= 7 && mode < 10) {
    await p.locator('.learning-start:enabled').click();
  } else {
    await p.locator('.order-toggle-button').first().click();
    await p.locator('.start-index-button').nth(range).click();
  }
  await p.locator(choices).first().waitFor();
  await p.evaluate(() => document.fonts.ready);
  assert.equal(await p.locator('vite-error-overlay, .study-result, .katex-error').count(), 0);
}

async function geometry(p, graded) {
  const result = await p.evaluate(({ choices, next, graded }) => {
    const rect = e => {
      const b = e.getBoundingClientRect();
      return [b.x, b.y, b.width, b.height].map(Math.round);
    };
    const options = [...document.querySelectorAll(choices)];
    const boxes = [...options, document.querySelector('.quiz-header')];
    const diagram = document.querySelector('.study-board > .structure-viewer, .reaction-equation-area');
    if (diagram) boxes.push(diagram);
    const required = graded ? [document.querySelector(next), document.querySelector('.learning-point')] : [];
    const visible = [...boxes, ...required].every(el => {
      const r = el.getBoundingClientRect();
      return r.width && r.height && r.top >= -1 && r.bottom <= innerHeight + 1 &&
        r.left >= -1 && r.right <= innerWidth + 1;
    });
    return { visible, boxes: boxes.map(rect), offset: [scrollX, scrollY, visualViewport.scale],
      overflow: document.documentElement.scrollWidth - innerWidth,
      moving: options.some(el => getComputedStyle(el).transform !== 'none' || el.getAnimations().length > 0) };
  }, { choices, next, graded });
  assert.deepEqual(result.offset, [0, 0, 1]);
  assert(result.visible && result.overflow <= 1 && !result.moving, JSON.stringify(result));
  return result.boxes;
}

async function magnify(p, mode, graded) {
  await p.locator('.figure-open').click();
  const dialog = p.locator('dialog[open]');
  await dialog.waitFor();
  const tabs = dialog.locator('.figure-tabs button');
  if (mode === 4) assert.equal(await tabs.count(), graded ? 2 : 0);
  if (mode === 2) {
    const drawings = await p.locator(choices).evaluateAll(buttons =>
      buttons.map(b => b.querySelector('svg').getAttribute('viewBox')));
    assert.equal(await tabs.count(), drawings.length);
    for (const [i, viewBox] of drawings.entries()) {
      await tabs.nth(i).click();
      assert.equal(await dialog.locator('.figure-window svg').getAttribute('viewBox'), viewBox);
    }
  }
  const viewport = dialog.locator('.figure-window');
  await dialog.getByRole('button', { name: '図を拡大する', exact: true }).click();
  assert.equal(await dialog.locator('output').textContent(), '150%');
  const { x, y, width, height } = await viewport.boundingBox();
  const left = await viewport.evaluate(e => e.scrollLeft);
  await p.mouse.move(x + width / 2, y + height / 2);
  await p.mouse.down();
  await p.mouse.move(x + width / 2 - 38, y + height / 2, { steps: 4 });
  await p.mouse.up();
  assert((await viewport.evaluate(e => e.scrollLeft)) > left + 20);
  await dialog.getByText('自動', { exact: true }).click();
  assert.equal(await dialog.locator('output').textContent(), '100%');
  await viewport.focus();
  await p.keyboard.press('Space');
  await p.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await p.locator('.study-result').count(), Number(graded));
}

async function createPage(browser, width, height, touch) {
  const p = await browser.newPage({ viewport: { width, height }, locale: 'ja-JP',
    hasTouch: touch, isMobile: touch, serviceWorkers: 'block', reducedMotion: 'no-preference' });
  p.setDefaultTimeout(10000);
  p.on('pageerror', e => failures.push(e.message));
  p.on('console', m => { if (m.type() === 'error') failures.push(m.text().slice(0, 150)); });
  await p.route('**/*', route => {
    if (route.request().url() === file) return route.continue();
    failures.push('Unexpected network access');
    return route.abort();
  });
  return p;
}

async function verify(browser, width, height, mode, theme, size, wrong = false) {
  const touch = width < 550 || height < 420;
  const p = await createPage(browser, width, height, touch);
  try {
    await enter(p, mode, theme, size);
    const before = await geometry(p, false);
    if (mode === 2 || mode === 4) {
      await magnify(p, mode, false);
      assert.deepEqual(await geometry(p, false), before);
    }
    const number = await p.locator('.progress-text').innerText();
    if (mode > 5) await p.waitForTimeout(330);
    const buttons = p.locator(choices);
    const choice = mode === 1 ? buttons.filter({ hasText: wrong ? 'エタン' : 'メタン' }) : buttons.first();
    if (touch) await choice.tap();
    else await choice.click();
    await p.locator('.study-result').waitFor();
    assert.equal(await p.locator('.study-board button.correct').count(), 1);
    assert.equal(await p.locator('.study-board button.selected').count(), 1);
    if (mode === 1) assert.equal(await p.locator('.result-incorrect').count(), Number(wrong));
    assert.deepEqual(await geometry(p, true), before);
    await choice.evaluate(el => el.click());
    await p.waitForTimeout(800);
    assert.deepEqual(await geometry(p, true), before);
    if (mode === 1) {
      await p.evaluate(() => {
        document.activeElement?.blur();
        window.getSelection().selectAllChildren(document.querySelector('.learning-point p'));
      });
      await p.keyboard.press('Enter');
      await p.keyboard.press('Space');
      assert.equal(await p.locator('.progress-text').innerText(), number);
      assert.equal(await p.locator('.study-result').count(), 1);
      await p.evaluate(() => window.getSelection().removeAllRanges());
      await p.evaluate(() => window.scrollTo(0,0));
    }
    if (mode === 2) {
      await p.locator('.show-names-button').press('Enter');
      assert.equal(await p.locator('.option-compound-name-hint').count(), await buttons.count());
      await p.locator('.show-names-button').press('Space');
      assert.equal(await p.locator('.option-compound-name-hint').count(), 0);
    }
    if (mode === 2 || mode === 4) await magnify(p, mode, true);
    assert.equal(await p.locator('.progress-text').innerText(), number);
    assert.deepEqual(await geometry(p, true), before);
    if (mode >= 7 && mode <= 9) {
      const detailToggle = p.getByRole('button', { name: '反応式・解説', exact: true });
      await detailToggle.click();
      await p.locator('.inorganic-detail:not([hidden]) .katex').first().waitFor();
      await detailToggle.click();
      assert.equal(await p.locator('.inorganic-detail').isVisible(), false);
      assert.deepEqual(await geometry(p,true), before);
    }
    if (mode === 1 && wrong) {
      await p.locator('.ai-tutor-toggle').click();
      await p.locator('.ai-tutor-question summary').click();
      const text = p.locator('.ai-tutor-question textarea');
      await text.fill('テスト');
      await text.press('Enter');
      assert.equal(await p.locator('.progress-text').innerText(), number);
      assert(await text.evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16));
      await p.locator('.ai-tutor-toggle').click();
    }
    await p.locator(next).click();
    await p.locator('.study-result').waitFor({ state: 'detached' });
    const q2 = await p.locator('.progress-text').innerText();
    assert.match(q2, /問題\s*2\s*\//);
    assert.equal(await p.locator('.katex-error,.ai-tutor-body,dialog[open]').count(), 0);
    console.log('PASS', width, height, mode, theme, size);
  } finally {
    await p.close();
  }
}

// Some labels grow only on replay. Use a real score from the second
// organic reaction set (ends in a long name and a multi-line explanation).
async function replay(browser) {
  const answers = require('../learning/reactions.json')
    .filter(row => row.learning_status === '使用').slice(10, 20).map(row => row.to);
  assert.equal(answers.length, 10);
  const p = await createPage(browser, 320, 568, true);
  try {
    await enter(p, 4, 'white', 1, 1);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) {
        await p.locator('.summary-button.restart').click();
        await p.locator(choices).first().waitFor();
        assert.match(await p.locator('.top-score-text').innerText(), /10\/10/);
      }
      for (const [i, answer] of answers.entries()) {
        const before = await geometry(p, false);
        const buttons = p.locator(choices);
        const index = (await buttons.allTextContents()).findIndex(value => value.trim() === answer);
        assert.notEqual(index, -1, answer);
        await buttons.nth(index).tap();
        await p.locator('.result-correct').waitFor();
        assert.deepEqual(await geometry(p, true), before, answer);
        assert(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1), answer);
        // Wait until the previous Next tap's double-activation guard is off.
        await p.waitForTimeout(330);
        await p.locator(next).tap();
        if (i < answers.length - 1) {
          await p.locator('.study-result').waitFor({ state: 'detached' });
        }
      }
      await p.locator('.summary-button.restart').waitFor();
    }
    console.log('PASS 320 568 reaction with a saved score');
  } finally {
    await p.close();
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (let mode = 1; mode <= 10; mode++) await verify(browser, 390, 844, mode, 'white', 1, false);
    for (const args of [
      [375, 667, 1, 'classic', 1, true], [320, 740, 2, 'navy', 2],
      [844, 390, 2, 'white', 1], [602, 755, 3, 'classic', 1],
      [768, 900, 4, 'navy', 1], [1280, 720, 1, 'white', 1],
    ]) await verify(browser, ...args);
    await replay(browser);
    assert.deepEqual(failures, []);
    console.log('QUIZ_FIT_PASS');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
