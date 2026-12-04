'use strict';
// Real-page smoke tests: spawn server.js, drive chromium through one player
// story per scenario. These complement the unit suites — each walks a feature
// end to end on the live page (care cards, sleep model, coupled needs,
// touch interaction, visitor statistics).
//
// Usage: node ops.test.cjs [scenario ...]
//   scenarios: interact, low-energy, dream, satisfied, visitor (default: all)
const { spawn } = require('child_process');
const { chromium } = require('/usr/local/lib/node_modules/@playwright/test');
const assert = require('node:assert/strict');

const PORT = 8099;
const BASE = `http://localhost:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Shared server + browser; one fresh context per scenario so localStorage
// never leaks between stories.
async function main() {
  const env = { ...process.env, PORT, OPS_TOKEN: 'ops-smoke-secret', STATS_FILE: '/tmp/ops-smoke-stats.json' };
  const server = spawn('node', ['server.js'], { cwd: __dirname, env, stdio: 'ignore' });
  const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--no-sandbox'] });
  const results = [];
  try {
    const wanted = process.argv.slice(2);
    const names = wanted.length ? wanted : Object.keys(SCENARIOS);
    for (const name of names) {
      const run = SCENARIOS[name];
      if (!run) { console.error('未知场景:', name, '可选:', Object.keys(SCENARIOS).join(', ')); process.exit(2); }
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      try {
        await run(page);
        console.log('PASS', name);
        results.push([name, true]);
      } catch (e) {
        console.error('FAIL', name + ':', e.message);
        results.push([name, false]);
      } finally {
        await context.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
    server.kill();
  }
  const failed = results.filter(([, ok]) => !ok).map(([n]) => n);
  if (failed.length) { console.error('失败场景:', failed.join(', ')); process.exit(1); }
  console.log('ops 冒烟全部通过:', results.map(([n]) => n).join(', '));
}

// The page saves on pagehide, which would overwrite a direct localStorage
// edit; instead the init script rewrites the save on every load.
function installSaveRewriter(page) {
  return page.addInitScript(() => {
    try {
      // Keep the changelog quiet: the version notice intercepts clicks and
      // would otherwise block every scenario after a version bump. Closing
      // on load is version-proof, unlike pinning a seen-version string.
      window.addEventListener('load', () => {
        const d = document.getElementById('update-dialog');
        if (d && d.open) d.close();
      });
      const raw = localStorage.getItem('slow-growing-v2');
      if (!raw) return;
      const r = JSON.parse(raw);
      const needs = localStorage.getItem('smoke-needs');
      if (needs && Array.isArray(r.needs)) r.needs = JSON.parse(needs);
      const legacy = localStorage.getItem('smoke-legacy');
      if (legacy && r.adopted) {
        // leftAt pinned to just before the save's update so validate() accepts it.
        r.legacy = Object.assign(JSON.parse(legacy), { leftAt: r.updated - 86400000 });
      }
      if (localStorage.getItem('smoke-moment') === 'due' && r.sleepAt != null) r.momentDueAt = Date.now() - 1000;
      localStorage.setItem('slow-growing-v2', JSON.stringify(r));
    } catch (_) { /* malformed saves are the engine's problem, not ours */ }
  });
}

async function gotoReady(page) {
  for (let i = 0; i < 30; i++) {
    try { await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 3000 }); break; }
    catch (_) { await sleep(300); }
  }
  await page.locator('#adopt-dialog').waitFor({ state: 'visible' });
}

async function adopt(page, kind = 'cat') {
  await page.locator(`.adopt-option[data-adopt="${kind}"]`).click();
  await page.locator('#adopt-confirm').click();
  await page.locator('[data-character]').waitFor({ state: 'visible' });
  for (let i = 0; i < 8; i++) {
    const open = await page.evaluate(() => !!document.querySelector('#guide-dialog')?.open).catch(() => false);
    if (!open) break;
    await page.locator('#guide-next').click().catch(() => {});
    await sleep(120);
  }
}

// Reload with forced needs (and optionally a due moment once the pet sleeps).
async function setNeeds(page, needs, momentDue = false) {
  await page.evaluate(n => localStorage.setItem('smoke-needs', JSON.stringify(n)), needs);
  if (momentDue) await page.evaluate(() => localStorage.setItem('smoke-moment', 'due'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-character]').waitFor({ state: 'visible' });
  await sleep(500);
}

async function needValues(page) {
  const texts = await page.locator('#needs .need-value').allInnerTexts();
  return texts.map(t => Number(t.match(/(\d+) \/ 100/)[1]));
}

const SCENARIOS = {
  // Touch interaction: gaze lean, tap affection, drag swing, per species.
  // Each species gets its own context so no save leaks across adoptions.
  async interact(page) {
    const browser = page.context().browser();
    for (const kind of ['cat', 'dog', 'baby', 'plant']) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const p = await ctx.newPage();
      p.setDefaultTimeout(20000);
      const errors = [];
      p.on('pageerror', e => errors.push(e.message));
      try {
        await installSaveRewriter(p);
        await gotoReady(p);
        await adopt(p, kind);
        const bb = await p.locator('[data-character]').boundingBox();
        const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
        const tf = () => p.locator('.pet-react').evaluate(el => el.style.transform || '');
        await p.mouse.move(cx + bb.width * 1.4, cy);
        await sleep(150);
        const gaze = await tf();
        await p.mouse.move(cx, cy);
        await sleep(60);
        await p.mouse.down(); await sleep(50); await p.mouse.up();
        await sleep(250);
        const affection = await p.locator('#room-art').evaluate(el => el.classList.contains('affection'));
        await sleep(900);
        await p.mouse.move(cx, cy); await sleep(60);
        await p.mouse.down();
        await p.mouse.move(cx + bb.width * 2, cy + bb.height * 0.2, { steps: 8 });
        await sleep(150);
        const swing = await tf();
        await p.mouse.up();
        await sleep(400);
        const habit = await p.locator('#room-art').evaluate(el => el.dataset.habit || '');
        await sleep(1900);
        const settled = await tf();
        assert.match(gaze, /rotate\(1\.\d|2\.\d/, kind + ' 注视侧身');
        assert.equal(affection, true, kind + ' 轻拍爱心');
        assert.match(swing, /rotate\(1[0-2]deg/, kind + ' 拖拽摆动');
        assert.ok(habit, kind + ' 拖拽后习惯动作');
        assert.ok(['', 'rotate(0deg)'].includes(settled), kind + ' 回正');
        assert.deepStrictEqual(errors, [], kind + ' 无页面错误');
      } finally {
        await ctx.close().catch(() => {});
      }
    }
  },

  // Low energy: play blocked with a rest hint, touch lulls to sleep, waking
  // while still exhausted keeps play blocked.
  async lowEnergy(page) {
    await installSaveRewriter(page);
    await gotoReady(page);
    await adopt(page);
    await setNeeds(page, [60, 60, 60, 0]);
    const playCard = page.locator('.care-cards .care-card', { hasText: '陪伴玩耍' });
    assert.match(await playCard.locator('.care-due').innerText(), /困得眼睛都睁不开了/);
    assert.match(await playCard.locator('.care-action').innerText(), /先睡觉/);
    assert.equal(await playCard.locator('.care-action').isDisabled(), true);
    assert.equal(await page.locator('#pet-touch').innerText(), '轻轻哄睡');
    await page.locator('#pet-touch').click();
    await sleep(400);
    assert.ok((await page.locator('#sleep-banner').count()) > 0, '睡眠横幅');
    assert.match(await page.locator('#toast').innerText(), /睡着了/);
    await page.locator('.sleep-wake').click();
    await sleep(300);
    assert.match(await playCard.locator('.care-due').innerText(), /困得眼睛都睁不开了/, '醒后仍疲惫');
  },

  // While asleep the only small moment offered is a dream bid, and answering
  // it closes the card.
  async dream(page) {
    await installSaveRewriter(page);
    await gotoReady(page);
    await adopt(page);
    await setNeeds(page, [60, 60, 60, 0]);
    await page.locator('#pet-touch').click();
    await sleep(400);
    assert.ok((await page.locator('#sleep-banner').count()) > 0, '已入睡');
    await setNeeds(page, [60, 60, 60, 0], true);
    const card = page.locator('#moment-card');
    await card.waitFor({ state: 'visible', timeout: 15000 });
    const text = await card.innerText();
    assert.ok(/睡着|噩梦|奶嘴/.test(text), '梦境事件文案: ' + text);
    await card.locator('#moment-hit').click();
    await sleep(400);
    assert.ok(await card.isHidden(), '回应后卡片关闭');
  },

  // Satisfied needs disable their cards gently, and completing a play
  // visibly spends energy and food at the coupled rates.
  async satisfied(page) {
    await installSaveRewriter(page);
    await gotoReady(page);
    await adopt(page);
    // Keep clean/mood a couple of points above the 95 line: one tick of
    // decay (95 - 0.0025/s) would otherwise dip them back under the gate.
    await setNeeds(page, [95, 97, 97, 90]);
    const names = await page.locator('.care-cards .care-card h3').allInnerTexts();
    const statusOf = id => page.locator('.care-cards .care-card', { hasText: id }).locator('.care-due').innerText();
    const buttonOf = id => page.locator('.care-cards .care-card', { hasText: id }).locator('.care-action');
    assert.match(await statusOf('喂养'), /吃得饱饱的/);
    assert.match(await statusOf('安抚休息'), /精力充沛/);
    for (const n of names) assert.match(await buttonOf(n).innerText(), /不用啦/);
    assert.equal(await buttonOf('喂养').isDisabled(), true);
    assert.equal(await buttonOf('安抚休息').isDisabled(), true);
    await setNeeds(page, [60, 60, 20, 60]);
    const before = await needValues(page);
    await page.locator('.care-cards .care-card', { hasText: '陪伴玩耍' }).locator('.care-action').click();
    await page.locator('#care-toggle').click();
    await page.locator('#care-dialog').waitFor({ state: 'hidden', timeout: 90000 });
    await sleep(400);
    const after = await needValues(page);
    assert.ok(after[3] < before[3], '玩耍消耗精力');
    assert.ok(after[0] < before[0], '玩耍消耗饱腹');
    assert.ok(after[2] > before[2], '玩耍提升心情');
  },

  // Visitor statistics: one stable id per browser, kept across reloads.
  async visitor(page) {
    const bodies = [];
    await page.route('**/api/stat', route => {
      try { bodies.push(JSON.parse(route.request().postData() || '{}')); } catch (_) { /* ignore */ }
      route.fulfill({ status: 200, body: '{"ok":true}', contentType: 'application/json' });
    });
    await installSaveRewriter(page);
    await gotoReady(page);
    await adopt(page);
    await sleep(22000);
    const seen = bodies.filter(b => /^v[0-9a-z]{6,32}$/i.test(b.visitor || ''));
    assert.ok(seen.length >= 1, '心跳携带访客 id');
    const vid = seen[0].visitor;
    assert.ok(bodies.every(b => b.visitor === undefined || b.visitor === vid), '访客 id 稳定');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(22000);
    const after = bodies.filter(b => /^v[0-9a-z]{6,32}$/i.test(b.visitor || ''));
    assert.ok(after.length >= 2 && after.every(b => b.visitor === vid), '刷新后 id 不变');
  },

  // Overnight greeting: same-day opens stay quiet, and the engine path works
  // in the browser (a tomorrow-morning open returns a line with the pet name).
  async morning(page) {
    await installSaveRewriter(page);
    await gotoReady(page);
    await adopt(page, 'cat');
    assert.ok(await page.locator('#info-dialog').isHidden(), '当日重开无晨间问候弹窗');
    const line = await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('slow-growing-v2') || 'null');
      const G = window.GameEngine;
      const fake = new Date(); fake.setDate(fake.getDate() + 1); fake.setHours(8, 15, 0, 0);
      return G.morningGreeting({ adopted: true, status: 'alive', selected: 'cat', criticalAt: null, name: '橘汐' },
        raw ? raw.updated : Date.now(), fake.getTime(), 0.5);
    });
    assert.equal(typeof line, 'string', '跨日早晨返回问候');
    assert.ok(line.startsWith('橘汐'), '问候以伙伴名字开头: ' + line);
  },

  // Legacy: a departed companion's memory shows on the growth page of the
  // next playthrough (injected via the save rewriter).
  async legacy(page) {
    await installSaveRewriter(page);
    await gotoReady(page);
    await adopt(page, 'cat');
    await page.evaluate(() => localStorage.setItem('smoke-legacy',
      JSON.stringify({ name: '老麦', type: 'dog', count: 2 })));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.nav-item[data-page="growth"]').waitFor({ state: 'visible' });
    await page.locator('.nav-item[data-page="growth"]').click();
    await sleep(400);
    const html = await page.locator('#secondary-page').innerHTML();
    assert.ok(html.includes('小屋的记忆'), '成长足迹页有小屋的记忆区块');
    assert.ok(html.includes('老麦'), '记忆块含上一位伙伴的名字');
    assert.ok(html.includes('小狗'), '记忆块含伙伴类别');
  }
};

main().catch(e => { console.error('运行错误:', e.message); process.exit(1); });
