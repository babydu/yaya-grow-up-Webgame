'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const G = require('./engine.js');
const DAY = 86400000;
const HOUR = 3600000;
const NOW = new Date(2026, 0, 31, 12).getTime();
function pet(type = 'cat', now = NOW) {
  return G.adopt(G.create(now), type, now);
}
function complete(s, action = 'mood', product = null, now = s.updated) {
  assert.equal(G.begin(s, action, product, now), null);
  return G.advance(s, s.task.seconds, now);
}
function legacy() {
  return { selected: 'dog', pets: { dog: { born: NOW - DAY, updated: NOW,
    needs: [20, 30, 40, 50], xp: 120, count: 12, seconds: 600,
    progress: [100, 10, 20, 30], leaves: 27, items: [0, 2],
    logs: [{ at: NOW - DAY, text: '旧日记' }],
    daily: { date: new Date(NOW).toLocaleDateString(), seconds: 50, count: 1 } } } };
}

test('CommonJS and native window exports, immutable definitions, isolated states', () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('./tuning.js'), 'utf8'), context);
  vm.runInNewContext(fs.readFileSync(require.resolve('./engine.js'), 'utf8'), context);
  assert.equal(typeof context.window.GameEngine.create, 'function');
  const a = G.create(NOW);
  const b = G.create(NOW);
  a.needs[0] = 0;
  assert.equal(b.needs[0], 40);
  assert.equal(b.selected, null);
  assert.equal(b.adopted, false);
  assert.equal(b.points, 60);
  assert.equal(G.stage(b).index, 0);
  assert.equal(Object.keys(G.profiles).length, 4);
  assert.ok(Object.isFrozen(G.catalog[0].gain));
  assert.equal(G.STAGES.count, 4);
  assert.deepEqual([...G.STAGES.ages], [0, 30, 180, 360]);
  assert.deepEqual([...G.STAGES.experience], [0, 100, 300, 600]);
  assert.ok(Object.isFrozen(G.STAGES.ages) && Object.isFrozen(G.STAGES.names));
  for (const type of Object.keys(G.STAGES.labels)) {
    assert.equal(G.STAGES.labels[type].length, G.STAGES.count);
  }
  for (const p of G.catalog) {
    for (const k of ['id', 'name', 'icon', 'category', 'types', 'minStage', 'price', 'pack', 'description', 'gain']) {
      assert.ok(Object.hasOwn(p, k));
    }
    assert.ok(['food', 'clean', 'comfort', 'nutrition', 'accessory', 'medical'].includes(p.category));
  }
});

test('adoption initializes supplies, rejects switching and invalid types', () => {
  for (const type of Object.keys(G.profiles)) {
    const s = pet(type);
    assert.equal(s.inventory[type + '-milk'], 5);
    assert.equal(s.inventory[type + '-clean'], 5);
    assert.throws(() => G.adopt(s, type, NOW));
    assert.throws(() => G.adopt(s, 'dog', NOW));
  }
  for (const type of ['fox', '__proto__', 'constructor', null]) {
    assert.throws(() => G.adopt(G.create(NOW), type, NOW));
  }
  const s = G.create(NOW);
  assert.equal(typeof G.begin(s, 'mood', null, NOW), 'string');
  assert.equal(typeof G.buy(s, 'cat-milk', NOW), 'string');
});

test('growth requires time AND care experience, all four stages and one-time rewards', () => {
  const s = pet();
  s.xp = 600;
  assert.equal(G.stage(s).index, 0);
  G.refresh(s, NOW + DAY);
  assert.equal(G.stage(s).index, 1);
  assert.equal(s.points, 80);
  G.refresh(s, NOW + 6 * DAY);
  assert.equal(G.stage(s).index, 2);
  G.refresh(s, NOW + 12 * DAY);
  assert.equal(G.stage(s).index, 3);
  assert.equal(G.stage(s).age, 360);
  assert.equal(G.stage(s).progress, 100);
  assert.equal(G.stage(s).next, null);
  assert.equal(s.points, 120);
  G.refresh(s, s.updated);
  assert.equal(G.load(JSON.stringify(s), null, s.updated).points, 120);
  assert.ok(G.milestones(s).every(m => m.unlocked));
  const young = pet();
  G.refresh(young, NOW + 20 * DAY);
  assert.equal(G.stage(young).index, 0);
  assert.equal(G.stage(young).progress, 0);
});

test('completion can unlock growth and reports care reward', () => {
  const s = pet();
  G.refresh(s, NOW + DAY);
  s.needs[3] = 60; // rested enough to play (low energy now blocks play)
  s.health = 100;
  s.xp = 90;
  const result = complete(s);
  assert.equal(s.xp, 100);
  assert.equal(s.stageIndex, 1);
  assert.equal(result.points, 5);
  assert.equal(s.points, 85);
});

test('begin deducts exactly once; pause, refresh, reload and resume preserve locked task', () => {
  const s = pet();
  assert.equal(G.begin(s, 'food', 'cat-milk', NOW), null);
  assert.equal(s.inventory['cat-milk'], 4);
  assert.equal(G.advance(s, 25, NOW), null);
  const locked = structuredClone(s.task);
  G.refresh(s, NOW + DAY);
  assert.deepEqual(s.task, locked);
  assert.equal(s.seconds, 25);
  const restored = G.load(JSON.stringify(s), null, s.updated);
  assert.equal(G.begin(restored, 'food', 'cat-milk', restored.updated), null);
  assert.equal(restored.inventory['cat-milk'], 4);
  assert.equal(typeof G.begin(restored, 'clean', 'cat-clean', restored.updated), 'string');
  assert.deepEqual(restored.task, locked);
  const result = G.advance(restored, 9999, restored.updated);
  assert.equal(result.points, 5);
  assert.equal(restored.seconds, 300);
  assert.equal(restored.count, 1);
  assert.equal(restored.daily.seconds, 275);
  const done = structuredClone(restored);
  assert.equal(G.advance(restored, 9999, restored.updated), null);
  assert.deepEqual(restored, done);
});

test('cooldowns, early need override and overfeeding prevention', () => {
  const s = pet();
  complete(s, 'food', 'cat-milk');
  assert.equal(s.needs[0], 85);
  assert.equal(typeof G.begin(s, 'food', 'cat-milk', NOW + HOUR), 'string');
  s.needs[0] = 34;
  assert.equal(G.begin(s, 'food', 'cat-milk', s.updated), null);
  completeTask(s);
  s.needs[0] = 0;
  assert.equal(typeof G.begin(s, 'food', 'cat-milk', s.updated), 'string');
  assert.equal(G.begin(s, 'food', 'cat-milk', s.updated + 60000), null);
  function completeTask(state) { G.advance(state, state.task.seconds, state.updated); }
});

test('active feeding survives stage change, serialization and resume with original duration', () => {
  const s = pet();
  s.xp = 100;
  G.begin(s, 'food', 'cat-milk', NOW);
  G.advance(s, 15, NOW);
  G.refresh(s, NOW + DAY);
  assert.equal(G.stage(s).index, 1);
  assert.equal(G.careOptions(s)[0].seconds, 240);
  assert.equal(s.task.seconds, 300);
  assert.equal(G.products(s, 'food').some(p => p.id === 'cat-milk'), false);
  const loaded = G.load(s, null, s.updated);
  assert.equal(G.begin(loaded, 'food', 'cat-milk', loaded.updated), null);
  assert.equal(loaded.inventory['cat-milk'], 4);
  assert.equal(G.advance(loaded, 285, loaded.updated).points, 5);
  assert.equal(loaded.seconds, 300);
  assert.equal(loaded.task, null);
});

test('daily care rewards cap at 40; reset and effective experience only', () => {
  const s = pet();
  for (let i = 0; i < 12; i++) {
    s.needs[2] = 0;
    s.needs[3] = 70; // play coupling drains energy; keep the rewards-cap test focused
    const result = complete(s, 'mood', null, NOW + i * 60000);
    assert.equal(result.points, i < 8 ? 5 : 0);
  }
  assert.equal(s.daily.earned, 40);
  assert.equal(s.points, 100);
  assert.equal(s.xp, 120);
  G.refresh(s, NOW + DAY);
  assert.equal(s.daily.earned, 0);
  assert.equal(s.daily.count, 0);
  s.needs[3] = 60; // a new day starts rested; exhaustion would block play
  s.needs[2] = 50;
  assert.equal(G.begin(s, 'mood', null, s.updated), null);
  s.needs[2] = 100;
  const xp = s.xp;
  assert.equal(G.advance(s, 60, s.updated).points, 0);
  assert.equal(s.xp, xp);
});

test('checkin uses local calendar across months, leap days, year and gaps; same day idempotent', () => {
  for (const [y, m, d] of [[2026, 0, 31], [2024, 1, 28], [2026, 11, 31]]) {
    const now = new Date(y, m, d, 23, 55).getTime();
    const s = pet('baby', now);
    assert.equal(G.checkin(s, now), null);
    const saved = structuredClone(s);
    assert.equal(G.checkin(s, now), null);
    assert.deepEqual(s, saved);
    const tomorrow = new Date(y, m, d + 1, 0, 5).getTime();
    G.checkin(s, tomorrow);
    assert.equal(s.checkin.streak, 2);
    assert.equal(s.points, 83);
    G.checkin(s, new Date(y, m, d + 3, 12).getTime());
    assert.equal(s.checkin.streak, 1);
  }
});

test('purchase validates points, species, stage, id and quantity; catalog covers stages', () => {
  const s = pet();
  const milkPrice = G.catalog.find(p => p.id === 'cat-milk').price;
  const beforeBuy = s.points;
  assert.equal(G.buy(s, 'cat-milk', NOW), null);
  assert.equal(s.points, beforeBuy - milkPrice);
  assert.equal(s.inventory['cat-milk'], 10);
  for (const id of ['dog-milk', 'cat-food-2', 'bad', '__proto__']) {
    assert.equal(typeof G.buy(s, id, NOW), 'string');
  }
  s.points = 0;
  assert.equal(typeof G.buy(s, 'cat-milk', NOW), 'string');
  assert.equal(s.inventory['cat-milk'], 10);
  for (const type of Object.keys(G.profiles)) {
    const a = pet(type);
    for (let index = 0; index < 4; index++) {
      a.xp = [0, 100, 300, 600][index];
      G.refresh(a, NOW + [0, 1, 6, 12][index] * DAY);
      const feed = type === 'plant' ? 'energy' : 'food';
      assert.ok(G.products(a, feed).some(p => p.category === 'food'));
      assert.ok(G.products(a, 'clean').length);
      assert.equal(G.careOptions(a).length, 4);
    }
  }
});

test('invalid product/action/stock and optional toy; free rest and play', () => {
  const s = pet();
  for (const [action, product] of [['bad', null], ['food', null], ['food', 'cat-toy'],
    ['food', 'dog-milk'], ['clean', 'cat-milk'], ['energy', 'cat-toy'], ['mood', 'cat-toy']]) {
    assert.equal(typeof G.begin(s, action, product, NOW), 'string');
    assert.equal(s.task, null);
  }
  assert.equal(G.buy(s, 'cat-toy', NOW), null);
  complete(s, 'mood', 'cat-toy');
  assert.equal(s.inventory['cat-toy'], 2);
  complete(s, 'energy');
  const a = pet();
  complete(a);
  assert.equal(a.needs[2], 100);
});

test('offline decay is elapsed-based, bounded, idempotent and never advances tasks', () => {
  const s = pet();
  G.begin(s, 'clean', 'cat-clean', NOW);
  G.refresh(s, NOW + 2 * HOUR);
  assert.deepEqual(s.needs, [10, 57, 45, 50]);
  assert.equal(s.task.elapsed, 0);
  const saved = structuredClone(s);
  G.refresh(s, s.updated);
  assert.deepEqual(s, saved);
  G.refresh(s, NOW + 100 * DAY);
  assert.deepEqual(s.needs, [0, 0, 0, 0]);
  assert.equal(s.xp, 0);
  assert.equal(s.count, 0);
});

test('relief handles both or either missing class, daily limit and stage transition soft locks', () => {
  for (const missing of [['food'], ['clean'], ['food', 'clean']]) {
    const s = pet();
    if (missing.includes('food')) s.inventory['cat-milk'] = 0;
    if (missing.includes('clean')) s.inventory['cat-clean'] = 0;
    assert.equal(G.relief(s, NOW), null);
    assert.equal(s.inventory['cat-milk'], missing.includes('food') ? 2 : 5);
    assert.equal(s.inventory['cat-clean'], missing.includes('clean') ? 2 : 5);
    assert.equal(typeof G.relief(s, NOW), 'string');
    s.inventory['cat-milk'] = 0;
    assert.equal(G.relief(s, NOW + DAY), null);
  }
  const s = pet();
  assert.equal(typeof G.relief(s, NOW), 'string');
  assert.equal(s.reliefDate, '');
  s.xp = 100;
  G.refresh(s, NOW + DAY);
  s.points = 0;
  assert.equal(G.relief(s, s.updated), null);
  assert.equal(s.inventory['cat-food-1'], 2);
  assert.equal(s.inventory['cat-clean'], 5);
});

test('touch cooldown, species responses, bond cap and epoch-zero first touch', () => {
  const messages = [];
  for (const type of Object.keys(G.profiles)) {
    const s = pet(type, 0);
    const first = G.touch(s, 0);
    assert.equal(first.rewarded, true);
    messages.push(first.message);
    assert.equal(G.touch(s, 59999).rewarded, false);
    assert.equal(G.touch(s, 60000).rewarded, true);
    s.bond = 100;
    assert.notEqual(G.touch(s, 120000).message, first.message);
    assert.equal(s.bond, 100);
  }
  assert.equal(new Set(messages).size, 4);
});

test('legacy migration preserves selected values, progress, diary and confirmation', () => {
  const raw = legacy();
  const copy = structuredClone(raw);
  const s = G.load(null, JSON.stringify(raw), NOW);
  assert.equal(s.selected, 'dog');
  assert.equal(s.adopted, false);
  for (const key of ['born', 'needs', 'xp', 'count', 'seconds', 'logs', 'progress', 'items']) {
    assert.deepEqual(s[key], raw.pets.dog[key]);
  }
  assert.equal(s.points, 27);
  assert.equal(s.daily.seconds, 50);
  const restored = G.load(JSON.stringify(s), null, NOW);
  G.adopt(restored, 'dog', NOW);
  assert.equal(restored.xp, 120);
  assert.equal(restored.born, raw.pets.dog.born);
  assert.deepEqual(restored.progress, [100, 10, 20, 30]);
  assert.equal(G.begin(restored, 'clean', 'dog-clean', NOW), null);
  assert.equal(restored.task.elapsed, 10);
  assert.equal(restored.inventory['dog-clean'], 4);
  assert.equal(G.begin(restored, 'clean', 'dog-clean', NOW), null);
  assert.equal(restored.inventory['dog-clean'], 4);
  assert.equal(G.advance(restored, 20, NOW).points, 5);
  assert.deepEqual(raw, copy);
  G.adopt(s, 'cat', NOW);
  assert.equal(s.xp, 0);
  assert.equal(s.points, 60);
  assert.deepEqual(s.progress, [0, 0, 0, 0]);
});

test('load clones input, prioritizes v2, rejects corrupt v2 without silent fallback', () => {
  const s = pet();
  const copy = structuredClone(s);
  const result = G.load(s, legacy(), NOW + HOUR);
  assert.equal(result.selected, 'cat');
  assert.deepEqual(s, copy);
  assert.throws(() => G.load('{', legacy(), NOW));
  assert.throws(() => G.load('', null, NOW));
  assert.deepEqual(G.load(null, null, NOW), G.create(NOW));
});

test('clock rollback loads an intact save instead of reporting corruption', () => {
  const s = pet();
  const saved = JSON.stringify(s);
  const back = G.load(saved, null, NOW - HOUR);
  assert.equal(back.selected, 'cat');
  assert.equal(back.updated, NOW);
  const old = legacy();
  const migrated = G.load(null, old, NOW - HOUR);
  assert.equal(migrated.selected, 'dog');
  assert.equal(migrated.updated, old.pets.dog.updated);
});

test('strict corrupt-save and numeric boundary rejection', () => {
  const changes = [s => { s.version = 1; }, s => { s.selected = '__proto__'; },
    s => { s.needs = [1, 2, 3]; }, s => { s.needs[0] = NaN; },
    s => { s.needs[0] = 101; }, s => { s.xp = -1; }, s => { s.count = 0.5; },
    s => { s.points = Infinity; }, s => { s.inventory['bad'] = 1; },
    s => { s.inventory['cat-milk'] = -1; }, s => { s.inventory['cat-milk'] = 1.5; },
    s => { s.daily.date = '2026-02-30'; }, s => { s.daily.earned = 41; },
    s => { s.checkin.date = '2099-01-01'; s.checkin.streak = 1; },
    s => { s.lastCare.bad = NOW; }, s => { s.lastTouch = NOW + 1; },
    s => { s.logs = [{ at: NOW, text: 1 }]; }, s => { s.born = NOW + 1; },
    s => { s.stageIndex = 3; }, s => { s.progress = [301, 0, 0, 0]; },
    s => { s.items = [9]; }, s => { s.task = {}; },
    s => { s.task = { actionId: 'food', productId: null, name: 'bad', seconds: 30, elapsed: 0 }; }];
  for (const change of changes) {
    const s = pet();
    change(s);
    assert.throws(() => G.load(s, null, NOW));
  }
  for (const now of [-1, NaN, Infinity, '123', 0.5, 8640000000000001]) assert.throws(() => G.create(now));
  const s = pet();
  const before = structuredClone(s);
  for (const delta of [-1, Infinity, NaN, '1']) assert.throws(() => G.advance(s, delta, NOW));
  assert.throws(() => G.refresh(s, NOW - 1));
  assert.deepEqual(s, before);
  const old = legacy();
  old.pets.dog.progress[0] = 301;
  assert.throws(() => G.load(null, old, NOW));
});

test('baby complementary feeding retains formula through stage 2 only', () => {
  const s = pet('baby');
  s.xp = 300;
  G.refresh(s, NOW + 6 * DAY);
  s.health = 100;
  s.criticalAt = null;
  const foods = G.products(s, 'food').map(p => p.id);
  assert.ok(foods.includes('baby-milk'));
  assert.ok(foods.includes('baby-food-2'));
  assert.equal(G.buy(s, 'baby-milk', s.updated), null);
  complete(s, 'food', 'baby-milk');
  s.xp = 600;
  G.refresh(s, NOW + 12 * DAY);
  assert.equal(G.products(s, 'food').some(p => p.id === 'baby-milk'), false);
});

test('nutrition is a complete meal: one stock deduction, capped gains and relief recognition', () => {
  for (const type of Object.keys(G.profiles)) {
    const s = pet(type);
    s.xp = 300;
    G.refresh(s, NOW + 6 * DAY);
    s.health = 100;
    s.criticalAt = null;
    s.inventory = { [type + '-clean']: 1 };
    const id = type + '-nutrition';
    const feed = type === 'plant' ? 'energy' : 'food';
    const meal = G.products(s, feed).find(p => p.id === id);
    assert.match(meal.description, /完整/);
    assert.equal(G.buy(s, id, s.updated), null);
    assert.equal(typeof G.relief(s, s.updated), 'string');
    assert.equal(s.reliefDate, '');
    s.needs = type === 'plant' ? [70, 50, 50, 40] : [70, 50, 50, 95];
    assert.equal(G.begin(s, feed, id, s.updated), null);
    assert.equal(G.begin(s, feed, id, s.updated), null);
    assert.equal(s.inventory[id], meal.pack - 1);
    assert.equal(Object.hasOwn(s.task, 'stapleId'), false);
    const restored = G.load(s, null, s.updated);
    G.advance(restored, restored.task.seconds, restored.updated);
    // A complete meal also gladdens the heart (+6 mood via the food coupling).
    assert.deepEqual(restored.needs, type === 'plant' ? [85, 50, 50, 90] : [100, 50, 56, 100]);
  }
});

test('decay derives from care intervals and uses destination stage for elapsed time', () => {
  for (const type of ['cat', 'baby']) {
    for (let index = 0; index < 4; index++) {
      const s = pet(type);
      s.xp = [0, 100, 300, 600][index];
      G.refresh(s, NOW + [0, 1, 6, 12][index] * DAY);
      s.needs = [100, 100, 100, 100];
      const options = G.careOptions(s);
      G.refresh(s, s.updated + HOUR);
      assert.deepEqual(s.needs, options.map(o => 100 - o.gain / o.intervalHours));
    }
  }
  const s = pet();
  s.xp = 100;
  G.refresh(s, NOW + DAY - HOUR);
  s.needs = [100, 100, 100, 100];
  G.refresh(s, NOW + DAY);
  assert.equal(G.stage(s).index, 1);
  assert.equal(s.needs[0], 100 - 45 / 4);
});

test('species-specific final stage names propagate to next, diary, products and milestones', () => {
  const finalNames = { baby: '小小侠客', cat: '成年猫', dog: '成年犬', plant: '盛放' };
  for (const type of Object.keys(G.profiles)) {
    const s = pet(type);
    s.xp = 300;
    G.refresh(s, NOW + 6 * DAY);
    const name = finalNames[type];
    assert.equal(G.stage(s).next.name, name);
    s.xp = 600;
    G.refresh(s, NOW + 12 * DAY);
    assert.equal(G.stage(s).name, name);
    assert.equal(G.milestones(s)[3].title, name);
    assert.ok(s.logs.some(l => l.text.includes(`进入${name}`)));
    const staple = G.products(s, type === 'plant' ? 'energy' : 'food').find(p => p.category === 'food');
    const stapleWord = { baby: '幼儿期', cat: '成年期', dog: '成年期', plant: '盛放期' }[type];
    assert.ok((staple.name + staple.description).includes(stapleWord));
  }
});

test('three emotional tiers and mature baby hugs', () => {
  for (const type of Object.keys(G.profiles)) {
    const messages = [0, 30, 65].map(bond => {
      const s = pet(type);
      s.bond = bond;
      return G.touch(s, NOW).message;
    });
    assert.equal(new Set(messages).size, 3);
    if (type === 'cat') assert.match(messages[2], /蹭蹭.*踩奶/);
    if (type === 'dog') assert.match(messages[2], /迎接.*腿边/);
  }
  for (const bond of [0, 30, 65]) {
    const s = pet('baby');
    s.bond = bond;
    s.xp = 600;
    G.refresh(s, NOW + 12 * DAY);
    s.health = 100;
    s.needs[3] = 60; // a rested baby wants a hug; an exhausted one falls asleep instead
    assert.match(G.touch(s, s.updated).message, /拥抱/);
  }
});

test('emotional milestones award exactly once at 30 and 65, including care crossings', () => {
  const s = pet();
  s.bond = 29;
  G.touch(s, NOW);
  assert.equal(s.bond, 30);
  assert.equal(s.points, 70);
  assert.deepEqual(s.emotionalMilestones, [30]);
  const saved = structuredClone(s);
  G.touch(s, NOW);
  assert.deepEqual(s, saved);
  s.bond = 63;
  complete(s);
  assert.equal(s.bond, 65);
  assert.equal(s.points, 85);
  assert.equal(s.daily.earned, 5);
  assert.deepEqual(s.emotionalMilestones, [30, 65]);
  assert.equal(s.logs.filter(l => l.text.includes('亲密度首次')).length, 2);
  const restored = G.load(JSON.stringify(s), null, NOW);
  G.refresh(restored, NOW);
  G.touch(restored, NOW + 60000);
  assert.equal(restored.points, 85);
  assert.equal(restored.logs.filter(l => l.text.includes('亲密度首次')).length, 2);
});

test('emotional field compatibility, catch-up rewards and corruption validation', () => {
  const old = pet();
  delete old.emotionalMilestones;
  assert.deepEqual(G.load(old, null, NOW).emotionalMilestones, []);
  assert.equal(Object.hasOwn(old, 'emotionalMilestones'), false);
  old.bond = 70;
  const loaded = G.load(old, null, NOW);
  assert.deepEqual(loaded.emotionalMilestones, [30, 65]);
  assert.equal(loaded.points, 80);
  assert.equal(G.load(loaded, null, NOW).points, 80);
  for (const value of [null, {}, [30, 30], [65, 65], [0], ['30'], [30, 65, 65], [Infinity]]) {
    const s = pet();
    s.bond = 100;
    s.emotionalMilestones = value;
    assert.throws(() => G.load(s, null, NOW));
  }
  const faded = pet();
  faded.bond = 20;
  faded.emotionalMilestones = [30];
  const loadedFaded = G.load(faded, null, NOW);
  assert.deepEqual(loadedFaded.emotionalMilestones, [30]);
  assert.equal(loadedFaded.bond, 20);
});

test('design pack: four profiles with bible names, kinds and per-type stage labels', () => {
  const expected = {
    baby: { name: '阿团', kind: '宝宝', stages: ['襁褓', '坐立', '学步', '小小侠客'] },
    cat: { name: '橘汐', kind: '小猫', stages: ['篮中小猫', '毛球', '铃铛少年', '成年猫'] },
    dog: { name: '麦芽', kind: '小狗', stages: ['篮中幼犬', '毛球小狗', '少年期', '成年犬'] },
    plant: { name: '团子', kind: '小植物', stages: ['破土', '幼苗', '含苞', '盛放'] }
  };
  for (const [type, e] of Object.entries(expected)) {
    assert.equal(G.profiles[type].name, e.name);
    assert.equal(G.profiles[type].kind, e.kind);
    for (let i = 0; i < 4; i++) {
      const s = pet(type);
      s.xp = 600;
      G.refresh(s, NOW + 12 * DAY);
      assert.equal(G.stage(s).name, e.stages[3]);
      assert.equal(G.milestones(s)[i].title, e.stages[i]);
      assert.equal(G.careOptions(s).map(a => a.name)[0], { baby: '喂养', cat: '喂养', dog: '喂养', plant: '浇水' }[type]);
    }
  }
});

test('plant care semantics: watering is free, fertilize consumes fertilizer', () => {
  const s = pet('plant');
  const options = G.careOptions(s);
  assert.deepEqual(options.map(a => a.name), ['浇水', '擦叶除虫', '晒太阳', '施肥']);
  assert.deepEqual(options.map(a => a.need), ['水分', '洁净度', '阳光', '养分']);
  assert.equal(G.products(s, 'food').length, 0);
  assert.ok(G.products(s, 'energy').some(p => p.id === 'plant-milk'));
  assert.ok(G.products(s, 'clean').some(p => p.id === 'plant-clean'));
  assert.deepEqual([...G.catalog.find(p => p.id === 'plant-milk').gain], [0, 0, 0, 45]);
  s.needs = [40, 50, 50, 40];
  assert.equal(typeof G.begin(s, 'food', 'plant-milk', s.updated), 'string');
  assert.equal(G.begin(s, 'food', null, s.updated), null);
  G.advance(s, s.task.seconds, s.updated);
  assert.equal(s.needs[0], 85);
  assert.equal(s.needs[3], 40);
  assert.equal(G.begin(s, 'energy', null, s.updated), '请选择消耗品');
  assert.equal(G.begin(s, 'energy', 'plant-milk', s.updated, 3), '一次施肥最多两份，薄肥勤施就好');
  assert.equal(G.buy(s, 'plant-milk', s.updated), null);
  const result = complete(s, 'energy', 'plant-milk');
  assert.equal(result.title, '照护完成');
  assert.equal(s.needs[3], 85);
});

test('accessory catalog: 16 items, per-type, prices and stage gating', () => {
  const accessories = G.catalog.filter(p => p.category === 'accessory');
  assert.equal(accessories.length, 16);
  for (const type of ['baby', 'cat', 'dog', 'plant']) {
    const own = accessories.filter(p => p.types.includes(type));
    assert.equal(own.length, 4);
    assert.deepEqual(own.map(p => p.minStage), [0, 1, 2, 3]);
    assert.deepEqual(own.map(p => p.price), [30, 45, 60, 80]);
    assert.equal(own.every(p => p.pack === 1), true);
  }
});

test('accessory wear: purchase then wear, swap, take off and validation', () => {
  const s = pet('cat');
  s.xp = 600;
  G.refresh(s, NOW + 12 * DAY);
  s.points = 200;
  assert.equal(G.buy(s, 'acc-cat-1', s.updated), null);
  assert.equal(s.inventory['acc-cat-1'], 1);
  assert.equal(G.wear(s, 'acc-cat-2', s.updated), '请先在生活小铺兑换这件饰物');
  assert.equal(G.wear(s, 'acc-dog-1', s.updated), '饰物不适用于当前对象');
  const young = pet('cat');
  assert.equal(G.wear(young, 'acc-cat-2', young.updated), '成长后才能佩戴这件饰物');
  assert.equal(G.wear(s, 'acc-cat-1', s.updated), null);
  assert.deepEqual(s.worn, { wear: 'acc-cat-1', place: null });
  assert.ok(s.logs.some(l => l.text.includes('针织围巾')));
  assert.equal(G.buy(s, 'acc-cat-2', s.updated), null);
  assert.equal(G.wear(s, 'acc-cat-2', s.updated), null);
  assert.deepEqual(s.worn, { wear: 'acc-cat-2', place: null });
  assert.equal(G.wear(s, 'acc-cat-2', s.updated), null);
  assert.deepEqual(s.worn, { wear: null, place: null });
  const loaded = G.load(s, null, s.updated + HOUR);
  assert.deepEqual(loaded.worn, { wear: null, place: null });
  s.worn = 'acc-cat-1';
  const wornLoad = G.load(s, null, s.updated + HOUR);
  assert.deepEqual(wornLoad.worn, { wear: 'acc-cat-1', place: null });
  s.worn = 'acc-cat-3';
  assert.throws(() => G.load(s, null, s.updated + HOUR));
  s.worn = 'plant-food-1';
  assert.throws(() => G.load(s, null, s.updated + HOUR));
});

test('dual accessory slots: wear and place coexist, same-slot swap, string migrate', () => {
  const s = pet('cat');
  s.xp = 600;
  G.refresh(s, NOW + 12 * DAY);
  s.points = 400;
  assert.equal(G.accessorySlot('acc-cat-1'), 'wear');
  assert.equal(G.accessorySlot('acc-cat-3'), 'place');
  assert.equal(G.buy(s, 'acc-cat-1', s.updated), null);
  assert.equal(G.buy(s, 'acc-cat-2', s.updated), null);
  assert.equal(G.buy(s, 'acc-cat-3', s.updated), null);
  assert.equal(G.buy(s, 'acc-cat-4', s.updated), null);
  assert.equal(G.wear(s, 'acc-cat-1', s.updated), null);
  assert.equal(G.wear(s, 'acc-cat-3', s.updated), null);
  assert.deepEqual(s.worn, { wear: 'acc-cat-1', place: 'acc-cat-3' });
  assert.equal(s.inventory['acc-cat-1'], 1);
  assert.equal(s.inventory['acc-cat-3'], 1);
  assert.equal(G.isEquipped(s, 'acc-cat-1'), true);
  assert.equal(G.isEquipped(s, 'acc-cat-3'), true);
  assert.equal(G.wear(s, 'acc-cat-2', s.updated), null);
  assert.deepEqual(s.worn, { wear: 'acc-cat-2', place: 'acc-cat-3' });
  assert.equal(G.wear(s, 'acc-cat-4', s.updated), null);
  assert.deepEqual(s.worn, { wear: 'acc-cat-2', place: 'acc-cat-4' });
  assert.equal(G.wear(s, 'acc-cat-2', s.updated), null);
  assert.deepEqual(s.worn, { wear: null, place: 'acc-cat-4' });
  assert.equal(s.inventory['acc-cat-2'], 1);
  assert.equal(G.wear(s, null, s.updated), null);
  assert.deepEqual(s.worn, { wear: null, place: null });
  const migrated = G.load(Object.assign(JSON.parse(JSON.stringify(s)), { worn: 'acc-cat-3' }), null, s.updated + HOUR);
  assert.deepEqual(migrated.worn, { wear: null, place: 'acc-cat-3' });
  const hat = G.load(Object.assign(JSON.parse(JSON.stringify(s)), { worn: 'acc-cat-1' }), null, s.updated + HOUR);
  assert.deepEqual(hat.worn, { wear: 'acc-cat-1', place: null });
});

test('worn accessory defaults to empty slots for legacy v2 saves and resets on adopt', () => {
  const s = pet('dog');
  const raw = JSON.parse(JSON.stringify(s));
  delete raw.worn;
  const loaded = G.load(raw, null, NOW + HOUR);
  assert.deepEqual(loaded.worn, { wear: null, place: null });
  const fresh = G.create(NOW);
  assert.deepEqual(fresh.worn, { wear: null, place: null });
  const adopted = G.adopt(G.create(NOW), 'plant', NOW);
  assert.deepEqual(adopted.worn, { wear: null, place: null });
  assert.ok(adopted.inventory['plant-milk'] === 5 && adopted.inventory['plant-clean'] === 5);
});

test('health drains per starving need with cap and recovers when needs stay satisfied', () => {
  const s = pet();
  s.needs = [0, 100, 100, 100];
  G.refresh(s, s.updated + 2 * HOUR);
  assert.equal(s.health, 98.5);
  const full = pet();
  full.needs = [0, 0, 0, 0];
  G.refresh(full, full.updated + 10 * HOUR);
  assert.equal(full.health, 70);
  const rising = pet();
  rising.needs = [80, 80, 80, 80];
  rising.health = 50;
  G.refresh(rising, rising.updated + HOUR / 2);
  assert.equal(rising.health, 50.5);
  const cared = pet();
  cared.health = 50;
  complete(cared, 'mood');
  assert.equal(cared.health, 52);
  const again = G.refresh(structuredClone(full), full.updated);
  assert.equal(again.health, full.health);
  assert.equal(again.criticalAt, full.criticalAt);
});

test('sickness tiers reduce growth and lock play while care keeps working', () => {
  const s = pet();
  s.health = 30;
  const sick = complete(s, 'mood');
  assert.match(sick.message, /成长 \+5/);
  assert.equal(s.xp, 5);
  assert.equal(s.health, 32);
  const weak = pet();
  weak.health = 15;
  assert.equal(G.touch(weak, weak.updated).message, '橘汐太虚弱了，先照顾好身体');
  assert.equal(typeof G.begin(weak, 'mood', null, weak.updated), 'string');
  assert.equal(G.begin(weak, 'food', 'cat-milk', weak.updated), null);
  assert.equal(G.checkin(weak, weak.updated), null);
  assert.equal(G.buy(weak, 'cat-clean', weak.updated), null);
  assert.equal(G.healthTier(pet()), 'healthy');
  const low = pet(); low.health = 55; assert.equal(G.healthTier(low), 'low');
  const ill = pet(); ill.health = 30; assert.equal(G.healthTier(ill), 'sick');
  const bad = pet(); bad.health = 10; assert.equal(G.healthTier(bad), 'critical');
  assert.equal(G.healthTier(G.create(NOW)), null);
});

test('medicine kit heals with purchase gate and stock handling', () => {
  const s = pet();
  assert.equal(G.buy(s, 'medicine-kit', s.updated), '橘汐很健康，暂不需要药箱');
  s.health = 50;
  assert.equal(G.buy(s, 'medicine-kit', s.updated), null);
  assert.equal(s.points, 35);
  s.health = 100;
  assert.equal(G.remedy(s, 'medicine-kit', s.updated), '橘汐很健康，暂不需要药箱');
  s.health = 50;
  assert.equal(G.remedy(s, 'medicine-kit', s.updated), null);
  assert.equal(s.health, 90);
  assert.equal(s.inventory['medicine-kit'], 0);
  s.health = 50;
  assert.equal(G.remedy(s, 'medicine-kit', s.updated), '库存不足，请先在生活小铺兑换');
  s.health = 30;
  s.points += 60;
  assert.equal(G.buy(s, 'revive-elixir', s.updated), null);
  assert.equal(G.remedy(s, 'revive-elixir', s.updated), null);
  assert.equal(s.health, 90);
  assert.equal(s.inventory['revive-elixir'], 0);
  s.health = 100;
  s.points += 60;
  assert.equal(G.buy(s, 'revive-elixir', s.updated), null);
  assert.equal(G.remedy(s, 'revive-elixir', s.updated), '橘汐状态还好，灵药先收好');
});

test('a spent kit cannot revive at zero health; only the elixir can', () => {
  const s = pet();
  s.health = 0;
  s.criticalAt = NOW - HOUR;
  s.inventory['medicine-kit'] = 1;
  s.inventory['revive-elixir'] = 1;
  const blocked = G.remedy(s, 'medicine-kit', NOW);
  assert.match(blocked, /回春灵药/);
  assert.equal(s.health, 0);
  assert.equal(s.inventory['medicine-kit'], 1);
  assert.equal(s.criticalAt, NOW - HOUR);
  // Stock check must not mask the real reason.
  const noStock = pet();
  noStock.health = 0;
  noStock.criticalAt = NOW - HOUR;
  assert.match(G.remedy(noStock, 'medicine-kit', NOW), /回春灵药/);
  // The elixir still works.
  assert.equal(G.remedy(s, 'revive-elixir', NOW), null);
  assert.equal(s.health, 60);
  assert.equal(s.criticalAt, null);
  assert.equal(s.inventory['revive-elixir'], 0);
  // A kit is still fine while some health remains.
  // A tiny residue below one point still counts as empty.
  const residue = pet();
  residue.health = 0.0001;
  residue.criticalAt = NOW - HOUR;
  residue.inventory['medicine-kit'] = 1;
  assert.match(G.remedy(residue, 'medicine-kit', NOW), /回春灵药/);
  assert.equal(residue.inventory['medicine-kit'], 1);
  // Any real health left, even inside the critical window, allows a kit.
  const low = pet();
  low.health = 5;
  low.criticalAt = NOW - HOUR;
  low.inventory['medicine-kit'] = 1;
  assert.equal(G.remedy(low, 'medicine-kit', NOW), null);
  assert.equal(low.health, 45);
});

test('critical window, elixir revival and re-entry', () => {
  const s = pet();
  s.needs = [0, 0, 0, 0];
  G.refresh(s, s.updated + 40 * HOUR);
  assert.equal(s.health, 0);
  assert.equal(s.criticalAt, s.updated);
  assert.match(s.logs.at(-1).text, /病危/);
  assert.equal(G.healthTier(s), 'critical');
  s.points += 60;
  assert.equal(G.buy(s, 'revive-elixir', s.updated), null);
  assert.equal(G.remedy(s, 'revive-elixir', s.updated), null);
  assert.equal(s.health, 60);
  assert.equal(s.criticalAt, null);
  assert.equal(s.status, 'alive');
  assert.match(s.logs.at(-1).text, /健康度恢复到/);
  s.needs = [0, 0, 0, 0];
  G.refresh(s, s.updated + 40 * HOUR);
  assert.equal(s.health, 0);
  assert.equal(s.criticalAt, s.updated);
});

test('neglect drains bond, elixir restores health only, milestones stay earned', () => {
  const fading = pet();
  fading.bond = 50;
  fading.needs = [0, 100, 100, 100];
  G.refresh(fading, fading.updated + 2 * HOUR);
  assert.equal(fading.health, 98.5);
  assert.equal(fading.bond, 49.3);
  const s = pet();
  s.bond = 80;
  s.emotionalMilestones = [30, 65];
  s.needs = [0, 0, 0, 0];
  G.refresh(s, s.updated + 40 * HOUR);
  assert.equal(s.health, 0);
  assert.equal(s.bond, 36);
  assert.match(s.logs.at(-1).text, /亲密度也受到了伤害/);
  const before = s.bond;
  s.points += 60;
  assert.equal(G.buy(s, 'revive-elixir', s.updated), null);
  assert.equal(G.remedy(s, 'revive-elixir', s.updated), null);
  assert.equal(s.health, 60);
  assert.equal(s.criticalAt, null);
  assert.equal(s.bond, before);
  assert.match(s.logs.at(-1).text, /心里的距离/);
  assert.deepEqual(s.emotionalMilestones, [30, 65]);
  const points = s.points;
  G.touch(s, s.updated);
  assert.equal(s.bond, 37);
  assert.equal(s.points, points);
  const loaded = G.load(JSON.stringify(s), null, s.updated);
  assert.deepEqual(loaded.emotionalMilestones, [30, 65]);
  assert.equal(loaded.bond, 37);
});

test('bond slowly fades with time even when healthy', () => {
  const s = pet();
  s.bond = 50;
  for (let i = 0; i < 10; i++) {
    s.needs = [80, 80, 80, 80];
    G.refresh(s, s.updated + HOUR);
  }
  assert.equal(s.health, 100);
  assert.ok(Math.abs(s.bond - 49) < 1e-6);
  const again = G.refresh(structuredClone(s), s.updated);
  assert.equal(again.bond, s.bond);
  const empty = pet();
  empty.bond = 0;
  empty.needs = [80, 80, 80, 80];
  G.refresh(empty, empty.updated + DAY);
  assert.equal(empty.bond, 0);
});

test('natural recovery above 20 clears the critical window', () => {
  const s = pet();
  s.health = 19.5;
  s.criticalAt = s.updated;
  s.needs = [80, 80, 80, 80];
  G.refresh(s, s.updated + HOUR);
  assert.equal(s.health, 20.5);
  assert.equal(s.criticalAt, null);
  assert.match(s.logs.at(-1).text, /稳定/);
});

test('departure after the window, per-type narrative and full reset via restart', () => {
  const flavor = { baby: /家人.*远方/, cat: /夜色.*远行/, dog: /夜色.*田野/, plant: /枯萎.*春泥/ };
  for (const [type, pattern] of Object.entries(flavor)) {
    const s = pet(type);
    s.needs = [0, 0, 0, 0];
    G.refresh(s, s.updated + 40 * HOUR);
    G.refresh(s, s.updated + 25 * HOUR);
    assert.equal(s.status, 'left');
    assert.equal(s.leftAt, s.updated);
    assert.equal(s.task, null);
    assert.match(s.logs.at(-1).text, pattern);
    assert.equal(G.healthTier(s), 'left');
    // The live rescue promise must not survive into the departed memorial.
    assert.ok(!s.logs.some(l => /还能挽回/.test(l.text)), type);
    assert.ok(s.logs.some(l => /最终没能等到挽回/.test(l.text)), type);
    assert.match(String(G.begin(s, 'food', type + '-milk', s.updated)), type === 'plant' ? /的这一季已经结束/ : /已经离开/);
    assert.equal(G.touch(s, s.updated).rewarded, false);
    assert.equal(typeof G.checkin(s, s.updated), 'string');
    assert.equal(typeof G.buy(s, 'cat-clean', s.updated), 'string');
    assert.equal(typeof G.wear(s, null, s.updated), 'string');
    assert.equal(typeof G.relief(s, s.updated), 'string');
    assert.equal(typeof G.remedy(s, 'revive-elixir', s.updated), 'string');
    const frozenAge = G.stage(s).age;
    G.refresh(s, s.updated + 10 * DAY);
    assert.equal(s.status, 'left');
    assert.equal(G.stage(s).age, frozenAge);
    const memorial = G.load(JSON.stringify(s), null, s.updated + HOUR);
    assert.equal(memorial.status, 'left');
    assert.equal(G.stage(memorial).age, frozenAge);
    assert.ok(!memorial.logs.some(l => /还能挽回/.test(l.text)));
    assert.throws(() => G.restart(pet(), NOW), /离开/);
    G.restart(s, s.updated);
    assert.equal(s.selected, null);
    assert.equal(s.adopted, false);
    assert.equal(s.health, 100);
    assert.equal(s.status, 'alive');
    assert.equal(s.criticalAt, null);
    assert.equal(s.leftAt, null);
    const fresh = G.adopt(structuredClone(s), type, s.updated);
    assert.equal(fresh.stageIndex, 0);
  }
});

test('legacy departed saves get stale rescue promises rewritten on load', () => {
  const s = pet('plant');
  s.status = 'left';
  s.health = 0;
  s.criticalAt = NOW - 2 * HOUR;
  s.leftAt = NOW - HOUR;
  s.logs = [
    { at: NOW - 3 * HOUR, text: '确认陪伴团子成长。' },
    { at: NOW - 2 * HOUR, text: '团子的健康度耗尽了，进入病危状态。24 小时内用安心药箱或回春灵药还能挽回。' },
    { at: NOW - HOUR, text: '团子的花朵安静地枯萎，化作春泥，把这一季的陪伴都留在了土里，等来年春风再起。' }
  ];
  const loaded = G.load(JSON.stringify(s), null, NOW);
  assert.equal(loaded.status, 'left');
  assert.ok(!loaded.logs.some(l => /还能挽回/.test(l.text)));
  assert.ok(loaded.logs.some(l => /最终没能等到挽回/.test(l.text)));
  assert.match(loaded.logs.at(-1).text, /枯萎.*春泥/);
});

test('legacy v2 saves default to healthy and reject corrupt health or status', () => {
  const raw = JSON.parse(JSON.stringify(pet('dog')));
  delete raw.health; delete raw.status; delete raw.criticalAt; delete raw.leftAt;
  const loaded = G.load(raw, null, NOW + HOUR);
  assert.equal(loaded.health, 100);
  assert.equal(loaded.status, 'alive');
  const brokenHealth = JSON.parse(JSON.stringify(pet('dog')));
  brokenHealth.health = 'full';
  assert.throws(() => G.load(brokenHealth, null, NOW + HOUR));
  const brokenStatus = JSON.parse(JSON.stringify(pet('dog')));
  brokenStatus.status = 'dead';
  assert.throws(() => G.load(brokenStatus, null, NOW + HOUR));
  const brokenWindow = JSON.parse(JSON.stringify(pet('dog')));
  brokenWindow.status = 'left';
  assert.throws(() => G.load(brokenWindow, null, NOW + HOUR));
});

test('care quantities scale stock cost, duration and gains', () => {
  const s = pet();
  assert.equal(typeof G.begin(s, 'mood', null, NOW, 2), 'string');
  assert.equal(s.task, null);
  s.needs[0] = 20;
  assert.equal(G.begin(s, 'food', 'cat-milk', NOW, 2), null);
  assert.equal(s.inventory['cat-milk'], 3);
  assert.equal(s.task.quantity, 2);
  assert.equal(s.task.seconds, 600);
  assert.equal(G.begin(s, 'food', 'cat-milk', NOW), null);
  assert.equal(s.inventory['cat-milk'], 3);
  const result = G.advance(s, s.task.seconds, s.updated);
  assert.match(result.message, /× 2/);
    assert.equal(s.needs[0], 100);
    assert.equal(s.needs[3], 84); // 70 + 10 from two milk units + 4 food coupling
  const single = pet();
  assert.equal(G.begin(single, 'food', 'cat-milk', NOW), null);
  assert.equal(single.task.quantity, 1);
  assert.equal(single.task.seconds, 300);
  const short = pet();
  assert.equal(G.begin(short, 'food', 'cat-milk', NOW, 3), '一餐最多两份，一次喂完就好');
  assert.equal(short.task, null);
  assert.equal(short.inventory['cat-milk'], 5);
});

test('validation scales task seconds by quantity and rejects mismatches', () => {
  const s = pet();
  s.needs[0] = 20;
  G.begin(s, 'food', 'cat-milk', NOW, 2);
  assert.equal(s.task.seconds, 600);
  const loaded = G.load(JSON.stringify(s), null, s.updated);
  assert.equal(loaded.task.seconds, 600);
  const overLimit = JSON.parse(JSON.stringify(s));
  overLimit.task.quantity = 13;
  assert.throws(() => G.load(overLimit, null, s.updated));
  const zeroQty = JSON.parse(JSON.stringify(s));
  zeroQty.task.quantity = 0;
  assert.throws(() => G.load(zeroQty, null, s.updated));
  const badSeconds = JSON.parse(JSON.stringify(s));
  badSeconds.task.seconds = 800;
  assert.throws(() => G.load(badSeconds, null, s.updated));
  const freeUnits = JSON.parse(JSON.stringify(s));
  freeUnits.task.productId = null;
  freeUnits.task.seconds = 300;
  assert.throws(() => G.load(freeUnits, null, s.updated));
});

test('night window halves decay, drain and critical countdown', () => {
  assert.throws(() => G.configureNight({ enabled: true, start: 24, end: 6 }));
  assert.throws(() => G.configureNight({ enabled: true, start: 22, end: 6.5 }));
  G.configureNight({ enabled: true, start: 22, end: 6 });
  const s = pet();
  const options = G.careOptions(s);
  G.refresh(s, NOW + 12 * HOUR);
  options.forEach((o, i) => {
    const rate = o.gain / o.intervalHours;
    const expected = Math.max(0, [40, 75, 65, 70][i] - rate * 11);
    assert.ok(Math.abs(s.needs[i] - expected) < 1e-9, `need ${i}`);
  });
  const rested = pet();
  rested.needs = [80, 80, 80, 80];
  rested.health = 50;
  G.refresh(rested, NOW + 0.5 * HOUR);
  assert.ok(Math.abs(rested.health - 50.5) < 1e-9);
  const dying = pet();
  dying.needs = [0, 0, 0, 0];
  dying.health = 3;
  G.refresh(dying, NOW + HOUR);
  assert.equal(dying.health, 0);
  assert.equal(dying.criticalAt, NOW + HOUR);
  G.refresh(dying, NOW + HOUR + 24 * HOUR);
  assert.equal(dying.status, 'alive');
  G.refresh(dying, NOW + HOUR + 28 * HOUR);
  assert.equal(dying.status, 'left');
  G.configureNight({ enabled: false, start: 22, end: 6 });
  const plain = pet();
  plain.needs = [80, 80, 80, 80];
  plain.health = 50;
  G.refresh(plain, NOW + 0.5 * HOUR);
  assert.ok(Math.abs(plain.health - 50.5) < 1e-9);
});

test('quantity above 12 is rejected so saves stay loadable', () => {
  const s = pet();
  s.inventory['cat-milk'] = 50;
  assert.equal(G.begin(s, 'food', 'cat-milk', NOW + HOUR, 13), '一餐最多两份，一次喂完就好');
  assert.equal(G.begin(s, 'food', 'cat-milk', NOW + HOUR, 2), null);
});

test('clean uses one unit and quality tiers change cleanliness', () => {
  for (const type of Object.keys(G.profiles)) {
    const basic = G.catalog.find(p => p.id === type + '-clean-basic');
    const comfort = G.catalog.find(p => p.id === type + '-clean');
    const plus = G.catalog.find(p => p.id === type + '-clean-plus');
    assert.equal(basic.gain[1], 35);
    assert.equal(basic.price, 15);
    assert.equal(comfort.gain[1], 45);
    assert.equal(comfort.price, 18);
    assert.equal(plus.gain[1], 55);
    assert.equal(plus.price, 24);
    assert.match(plus.description, /专业人士/);
  }
  for (let i = 1; i < 4; i++) {
    const plus = G.catalog.find(p => p.id === 'plant-food-' + i + '-plus');
    const base = G.catalog.find(p => p.id === 'plant-food-' + i);
    assert.equal(plus.gain[3], 55);
    assert.equal(plus.price, base.price + 6);
  }
  assert.equal(G.careQuantityCap('clean', 'baby-clean'), 1);
  assert.equal(G.careQuantityCap('food', 'cat-milk'), 2);
  assert.equal(G.careQuantityCap('food', 'cat-nutrition'), 1);
  assert.equal(G.careQuantityCap('energy', 'plant-milk'), 2);
  assert.equal(G.careQuantityCap('energy', 'plant-nutrition'), 1);
  const s = pet('baby');
  s.needs[1] = 20;
  assert.equal(G.begin(s, 'clean', 'baby-clean', NOW, 2), '这次照料一次只用一份');
  assert.equal(s.inventory['baby-clean'], 5);
  assert.equal(G.begin(s, 'clean', 'baby-clean', NOW), null);
  assert.equal(s.task.quantity, 1);
  assert.equal(s.task.seconds, 30);
  G.advance(s, 30, s.updated);
  assert.equal(s.needs[1], 65);
  const plus = pet('baby');
  plus.needs[1] = 20;
  plus.inventory['baby-clean-plus'] = 1;
  assert.equal(G.begin(plus, 'clean', 'baby-clean-plus', NOW), null);
  G.advance(plus, 30, plus.updated);
  assert.equal(plus.needs[1], 75);
  const meal = pet();
  meal.xp = 300;
  G.refresh(meal, NOW + 6 * DAY);
  meal.health = 100;
  meal.criticalAt = null;
  meal.points = 100;
  assert.equal(G.buy(meal, 'cat-nutrition', meal.updated), null);
  assert.equal(G.begin(meal, 'food', 'cat-nutrition', meal.updated, 2), '这次照料一次只用一份');
});

test('nightSpanMs stays bounded for extreme spans', () => {
  G.configureNight({ enabled: true, start: 22, end: 6 });
  const huge = pet();
  huge.born = 0;
  huge.updated = 0;
  huge.logs = [];
  huge.daily = { date: '1970-01-01', seconds: 0, count: 0, earned: 0 };
  G.refresh(huge, 8640000000000000);
  assert.ok(Number.isFinite(huge.needs[0]) && huge.needs[0] >= 0);
  G.configureNight({ enabled: false, start: 22, end: 6 });
});

test('tuneHours clamps a corrupted near-zero updated without spinning', () => {
  const broken = pet();
  broken.updated = 0;
  broken.born = 0;
  broken.logs = [];
  broken.daily = { date: '1970-01-01', seconds: 0, count: 0, earned: 0 };
  const start = process.hrtime.bigint();
  G.refresh(broken, NOW);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(ms < 200, `corrupted save blocked for ${ms.toFixed(1)}ms`);
  assert.ok(Number.isFinite(broken.needs[0]) && broken.needs[0] >= 0);
});

test('criticalRemaining shares the night-halved countdown with the engine', () => {
  G.configureNight({ enabled: true, start: 22, end: 6 });
  const dying = pet();
  dying.needs = [0, 0, 0, 0];
  dying.health = 3;
  G.refresh(dying, NOW + HOUR);
  assert.equal(dying.criticalAt, NOW + HOUR);
  assert.ok(Math.abs(G.criticalRemaining(dying, NOW + HOUR) - 24) < 1e-9);
  assert.ok(Math.abs(G.criticalRemaining(dying, NOW + HOUR + 24 * HOUR) - 4) < 1e-9);
  assert.equal(G.criticalRemaining(dying, NOW + HOUR + 28 * HOUR), 0);
  assert.equal(G.criticalRemaining(pet(), NOW), null);
  G.configureNight({ enabled: false, start: 22, end: 6 });
});

test('custom pet name flows through adoption, logs and validation', () => {
  const named = G.create(NOW);
  G.adopt(named, 'cat', NOW, '  小橘  ');
  assert.equal(named.name, '小橘');
  assert.equal(G.petName(named), '小橘');
  assert.ok(named.logs.some(l => l.text.includes('小橘')));
  named.needs = [0, 0, 0, 0];
  named.health = 0;
  G.refresh(named, NOW + HOUR);
  assert.ok(named.logs.some(l => l.text.includes('小橘') && l.text.includes('病危')));
  named.inventory['revive-elixir'] = 1;
  G.remedy(named, 'revive-elixir', NOW + HOUR + 60000);
  assert.ok(named.logs.some(l => l.text.includes('小橘') && l.text.includes('健康度恢复')));
  const unnamed = G.create(NOW);
  G.adopt(unnamed, 'dog', NOW);
  assert.equal(unnamed.name, null);
  assert.equal(G.petName(unnamed), '麦芽');
  assert.ok(unnamed.logs.some(l => l.text.includes('麦芽')));
  assert.throws(() => G.adopt(G.create(NOW), 'cat', NOW, 'x'.repeat(13)));
  const old = G.create(NOW);
  G.adopt(old, 'cat', NOW);
  const legacy = { ...old };
  delete legacy.name;
  assert.equal(G.petName(G.load(JSON.stringify(legacy), null, NOW)), '橘汐');
});

test('empty name input falls back to the default name', () => {
  const s = G.create(NOW);
  G.adopt(s, 'cat', NOW, '   ');
  assert.equal(s.name, null);
  assert.equal(G.petName(s), '橘汐');
});

test('care pace scales intervals and decay, default stays normal', () => {
  try {
    assert.throws(() => G.configurePace('busy'));
    const s = pet();
    const normal = G.careOptions(s).map(a => a.intervalHours);
    assert.deepEqual(normal, [3, 5, 3.5, 4]);
    G.configurePace('relaxed');
    const relaxed = G.careOptions(s);
    assert.deepEqual(relaxed.map(a => a.intervalHours), [4.5, 7.5, 5.25, 6]);
    s.needs = [100, 100, 100, 100];
    G.refresh(s, s.updated + HOUR);
    assert.deepEqual(s.needs, relaxed.map(o => 100 - o.gain / o.intervalHours));
    G.configurePace('tight');
    const tight = pet();
    assert.deepEqual(G.careOptions(tight).map(a => a.intervalHours), [2.25, 3.75, 2.625, 3]);
    assert.equal(G.careOptions(tight)[0].seconds, 300);
  } finally {
    G.configurePace('normal');
  }
  assert.deepEqual(G.careOptions(pet()).map(a => a.intervalHours), [3, 5, 3.5, 4]);
});

test('short moments: plant stays quiet, companions get 10s prompts', () => {
  assert.equal(G.moments('plant').length, 0);
  assert.ok(G.profiles.plant.rhythm.includes('安静'));
  for (const type of ['cat', 'dog', 'baby']) {
    const pool = G.moments(type);
    assert.ok(pool.length >= 12, type + ' keeps at least the shared pool');
    assert.ok(pool.some(m => m.id.endsWith('hiccup')));
    assert.ok(pool.some(m => m.id.endsWith('ball')));
    assert.ok(pool.some(m => m.id.endsWith('dream')));
    // Enriched pool keeps ids unique so the no-repeat pick never stalls.
    assert.equal(new Set(pool.map(m => m.id)).size, pool.length);
    assert.match(G.profiles[type].rhythm, /10 秒/);
    // Every companion moment carries a signature habit for its portrait.
    assert.ok(pool.every(m => typeof m.habit === 'string' && m.habit.length > 0));
  }
  const plant = pet('plant');
  assert.equal(plant.momentDueAt, null);
  assert.equal(G.startMoment(plant, NOW, 0), null);
  const s = pet();
  assert.equal(s.momentDueAt, NOW + 10 * 60 * 1000);
  assert.equal(G.startMoment(s, NOW, 0), null);
  const due = s.momentDueAt;
  const first = G.startMoment(s, due, 0);
  assert.equal(first.id, 'cat-hiccup');
  assert.equal(first.habit, 'knead');
  assert.match(first.prompt, /橘汐/);
  assert.equal(first.until, due + 10000);
  assert.equal(s.momentDueAt, due + 10 * 60 * 1000);
  const second = G.startMoment(s, s.momentDueAt, 0);
  assert.equal(second.id, 'cat-ball');
  s.bond = 10;
  G.resolveMoment(s, s.updated, 'hit', 0);
  assert.equal(s.bond, 12);
  assert.match(s.logs.at(-1).text, /亲密度 \+2/);
  const later = s.updated + 5000;
  G.resolveMoment(s, later, 'defer', 0);
  assert.equal(s.updated, later);
  s.bond = 12;
  const gap = s.momentDueAt - s.updated;
  assert.ok(gap >= 10 * 60 * 1000 && gap < 25 * 60 * 1000);
  G.resolveMoment(s, s.updated, 'miss', 0.5);
  assert.equal(s.bond, 11);
  const before = s.bond;
  G.resolveMoment(s, s.updated, 'defer', 0);
  assert.equal(s.bond, before);
  s.bond = 99;
  G.resolveMoment(s, s.updated, 'hit', 0);
  assert.equal(s.bond, 100);
  s.bond = 0;
  G.resolveMoment(s, s.updated, 'miss', 0);
  assert.equal(s.bond, 0);
  s.health = 19;
  s.momentDueAt = s.updated;
  assert.equal(G.startMoment(s, s.updated, 0), null);
  assert.throws(() => G.startMoment(s, s.updated, 1));
  assert.throws(() => G.resolveMoment(s, s.updated, 'skip', 0));
  const raw = JSON.parse(JSON.stringify(pet('dog')));
  delete raw.momentDueAt;
  delete raw.momentLastId;
  const loaded = G.load(raw, null, NOW + HOUR);
  assert.equal(loaded.momentDueAt, NOW + HOUR + 10 * 60 * 1000);
  assert.equal(loaded.momentLastId, null);
});

test('short moments: resolve refreshes stale save before writing the log', () => {
  const s = pet();
  s.momentDueAt = NOW;
  const m = G.startMoment(s, NOW, 0);
  G.resolveMoment(s, NOW + 5000, 'hit', 0);
  assert.ok(!s.moments);
  assert.equal(s.momentLastId, m.id);
  assert.equal(s.updated, NOW + 5000);
  assert.match(s.logs.at(-1).text, /亲密度 \+2/);
});

test('critical care lock, medicine gating and health-scaled yields', () => {
  const s = pet();
  const foodId = G.products(s, 'food')[0].id;
  s.health = 0;
  s.criticalAt = NOW;
  for (const action of ['food', 'clean', 'mood', 'energy']) {
    const pid = action === 'food' ? foodId : null;
    assert.match(G.begin(s, action, pid, NOW), /病危了，先用安心药箱或回春灵药挽回/);
    // The UI uses careBlock as the single source of truth for disabling cards.
    assert.match(G.careBlock(s, action), /病危了，先用安心药箱或回春灵药挽回/);
  }
  assert.equal(s.task, null);
  // Healthy or low-but-not-critical states are not blocked by careBlock.
  s.criticalAt = null;
  s.health = 100;
  for (const action of ['food', 'clean', 'mood', 'energy']) assert.equal(G.careBlock(s, action), null);
  s.health = 15;
  assert.equal(G.careBlock(s, 'food'), null);
  assert.match(G.careBlock(s, 'mood'), /太虚弱了，先照顾好身体/);
  s.status = 'left';
  assert.match(G.careBlock(s, 'food'), /已经离开/);
  s.status = 'alive';
  // At zero health the kit cannot revive; buying one for later is still allowed.
  s.health = 0;
  s.criticalAt = NOW;
  assert.equal(G.buy(s, 'medicine-kit', NOW), null);
  assert.match(G.remedy(s, 'medicine-kit', NOW), /回春灵药/);
  assert.equal(s.health, 0);
  s.points = 60;
  assert.equal(G.buy(s, 'revive-elixir', NOW), null);
  assert.equal(G.remedy(s, 'revive-elixir', NOW), null);
  assert.equal(s.criticalAt, null);
  assert.equal(s.health, 60);
  s.needs[3] = 20;
  const moodBase = s.needs[2];
  assert.equal(G.begin(s, 'mood', null, NOW), null);
  G.advance(s, 60000, NOW);
  assert.ok(Math.abs(s.needs[2] - (moodBase + 35 * 0.82)) < 1e-9);

  const h = pet();
  const hid = G.products(h, 'food')[0].id;
  h.inventory[hid] = 1;
  const foodBase = h.needs[0];
  assert.equal(G.begin(h, 'food', hid, NOW), null);
  G.advance(h, 3600000, NOW);
  assert.ok(Math.abs(h.needs[0] - (foodBase + 45)) < 1e-9);

  const w = pet();
  const wid = G.products(w, 'food')[0].id;
  w.inventory[wid] = 1;
  w.health = 20;
  w.needs[3] = 20;
  const weakBase = w.needs[0];
  assert.equal(G.begin(w, 'food', wid, NOW), null);
  G.advance(w, 3600000, NOW);
  assert.ok(Math.abs(w.needs[0] - (weakBase + 45 * 0.64)) < 1e-9);

  const c = pet();
  const cid = G.products(c, 'food')[0].id;
  c.inventory[cid] = 1;
  const critBase = c.needs[0];
  assert.equal(G.begin(c, 'food', cid, NOW), null);
  c.health = 0;
  c.criticalAt = NOW;
  c.needs[3] = 20;
  const done = G.advance(c, 3600000, NOW);
  assert.equal(done.title, '照护完成');
  assert.ok(Math.abs(c.needs[0] - (critBase + 45 * 0.55)) < 1e-9);
  assert.equal(c.criticalAt, NOW);
});

test('nanny cares for all due actions at double consumption', () => {
  const s = pet();
  s.inventory['cat-milk'] = 2;
  const r = G.nanny(s, NOW);
  assert.equal(r.cared.length, 4);
  assert.equal(s.inventory['cat-milk'], 0);
  assert.equal(s.inventory['cat-clean'], 3);
  // Play coupling spends food and energy; energy coupling spends food and
  // clean, so after all four rounds food settles below its 80 line while the
  // pet sleeps — the sitter never wakes it to top up.
  assert.ok(s.needs[0] >= 70, 'food stays near full after coupling: ' + s.needs[0]);
  assert.ok(s.needs[1] >= 95);
  assert.ok(s.needs[2] >= 95);
  assert.ok(s.needs[3] >= 80);
  assert.ok(G.isAsleep(s) || s.needs[3] >= 100);
  assert.equal(s.task, null);
});

test('nanny restocks at double price and blocks without points', () => {
  const milkPrice = G.catalog.find(p => p.id === 'cat-milk').price;
  const s = pet();
  s.needs = [40, 100, 100, 100];
  s.inventory['cat-milk'] = 0;
  s.points = 60;
  const r = G.nanny(s, NOW);
  assert.equal(r.cared.length, 1);
  assert.equal(s.inventory['cat-milk'], 3);
  assert.equal(s.points, 60 - milkPrice * 2); // double-price restock, no care-point reward
  assert.ok(s.logs.some(l => l.text.includes('贴心管家按双倍价格代购了')));

  const t = pet();
  t.needs = [40, 100, 100, 100];
  t.inventory['cat-milk'] = 0;
  t.points = 5;
  const r2 = G.nanny(t, NOW);
  assert.equal(r2.cared.length, 0);
  assert.ok(r2.blocked);
  assert.equal(t.points, 5);
  assert.equal(t.inventory['cat-milk'], 0);

  const single = pet();
  single.needs = [40, 100, 100, 100];
  single.lastCare = { food: NOW - 4 * 3600000 };
  single.inventory['cat-milk'] = 1;
  single.points = 1000;
  const r3 = G.nanny(single, NOW);
  assert.equal(r3.cared.length, 1);
  assert.equal(single.inventory['cat-milk'], 4);
  assert.equal(single.points, 1000 - milkPrice * 2); // double-price restock, no care points
});

test('nanny matches needs/xp/bond but earns no care points', () => {
  const manual = pet();
  manual.needs = [20, 100, 100, 100];
  manual.lastCare = { food: NOW - 60000 };
  manual.inventory['cat-milk'] = 4;
  G.begin(manual, 'food', 'cat-milk', NOW);
  G.advance(manual, manual.task.seconds, NOW);

  const nanny = pet();
  nanny.needs = [20, 100, 100, 100];
  nanny.lastCare = { food: NOW - 60000 };
  nanny.inventory['cat-milk'] = 4;
  G.nanny(nanny, NOW);

  assert.deepEqual(nanny.needs.map(Math.round), manual.needs.map(Math.round));
  assert.equal(nanny.xp, manual.xp);
  assert.equal(Math.round(nanny.bond), Math.round(manual.bond));
  // Care yield (needs/xp/bond) matches manual, but the nanny earns no points.
  assert.equal(nanny.points, manual.points - 5);
  assert.equal(manual.inventory['cat-milk'], 3);
  assert.equal(nanny.inventory['cat-milk'], 2);
});

test('nanny trigger thresholds and guards', () => {
  const s = pet();
  s.needs = [20, 100, 100, 100];
  s.lastCare = { food: NOW };
  s.inventory['cat-milk'] = 2;
  assert.equal(G.nanny(s, NOW).cared.length, 0);
  s.lastCare.food = NOW - 60000;
  assert.equal(G.nanny(s, NOW).cared.length, 1);
  assert.equal(s.needs[0], 65);

  const t = pet();
  t.needs = [40, 100, 100, 100];
  t.lastCare = { food: NOW };
  t.inventory['cat-milk'] = 2;
  assert.equal(G.nanny(t, NOW).cared.length, 0);
  assert.equal(t.inventory['cat-milk'], 2);

  const u = pet();
  u.needs = [20, 100, 100, 100];
  u.lastCare = { food: NOW };
  u.inventory['cat-milk'] = 2;
  u.criticalAt = NOW;
  assert.equal(G.nanny(u, NOW).cared.length, 0);

  const w = pet();
  w.needs = [100, 100, 20, 100];
  w.lastCare = { mood: NOW - 60000 };
  const before = JSON.stringify(w.inventory);
  const pointsBefore = w.points;
  const r3 = G.nanny(w, NOW);
  assert.equal(r3.cared.length, 1);
  assert.equal(JSON.stringify(w.inventory), before);
  assert.equal(w.points, pointsBefore); // nanny care does not add points
});

test('departed pets reject both medicines with a gentle hint', () => {
  const s = pet();
  s.status = 'left';
  s.criticalAt = NOW - 2 * DAY;
  s.leftAt = NOW - DAY;
  s.inventory['medicine-kit'] = 1;
  s.inventory['revive-elixir'] = 1;
  assert.match(G.buy(s, 'medicine-kit', NOW), /已经离开/);
  assert.match(G.buy(s, 'revive-elixir', NOW), /已经离开/);
  assert.match(G.remedy(s, 'medicine-kit', NOW), /已经离开/);
  assert.match(G.remedy(s, 'revive-elixir', NOW), /已经离开/);
  assert.equal(s.health, 100);
  assert.equal(s.inventory['medicine-kit'], 1);
  assert.equal(s.inventory['revive-elixir'], 1);
  const kitLog = s.logs.at(-1);
  assert.ok(s.logs.every(l => !l.text.includes('恢复到')));
});

// Accessory dye variants: three tints persist in state, variant 0 clears, guards reject misuse.
{
  const s = pet();
  s.inventory['acc-cat-1'] = 1;
  assert.equal(G.dye(s, 'acc-cat-1', 2, NOW), null);
  assert.equal(s.tints['acc-cat-1'], 2);
  assert.equal(G.dye(s, 'acc-cat-1', 2, NOW), null);
  assert.equal(G.dye(s, 'acc-cat-1', 0, NOW), null);
  assert.ok(!('acc-cat-1' in s.tints));
  assert.equal(G.dye(s, 'acc-cat-1', 3, NOW), '染色方案无效');
  assert.equal(G.dye(s, 'acc-cat-1', 1.5, NOW), '染色方案无效');
  assert.equal(G.dye(s, 'food-cat-1', 1, NOW), '染色方案不适用于这件商品');
  assert.equal(G.dye(s, 'acc-cat-2', 1, NOW), '请先在生活小铺兑换这件饰物');
  const gone = pet();
  gone.status = 'left';
  gone.criticalAt = NOW - 1000;
  gone.leftAt = NOW;
  assert.equal(G.dye(gone, 'acc-cat-1', 1, NOW), '橘汐已经离开，开始新的陪伴吧');
  const loaded = JSON.parse(JSON.stringify(s));
  delete loaded.tints;
  assert.deepEqual(G.load(JSON.stringify(loaded), null, NOW).tints, {});
  const badId = JSON.parse(JSON.stringify(s));
  badId.tints['food-cat-1'] = 1;
  assert.throws(() => G.load(JSON.stringify(badId), null, NOW));
  const badVar = JSON.parse(JSON.stringify(s));
  badVar.tints['acc-cat-1'] = 5;
  assert.throws(() => G.load(JSON.stringify(badVar), null, NOW));
  assert.deepEqual(G.DYE.hues, [0, 30, 200]);
  assert.deepEqual(G.DYE.names, ['本色', '暖调', '冷调']);
}

test('daily micro-tasks reward once per day and reset on a new day', () => {
  const s = pet();
  const start = s.points;
  assert.equal(G.dailyTasks(s).length, 3);
  assert.ok(G.dailyTasks(s).every(t => t.done === false));
  assert.equal(G.completeDailyTask(s, 'care', NOW), 4);
  assert.equal(s.points, start + 4);
  assert.equal(G.completeDailyTask(s, 'care', NOW), 0);
  assert.equal(G.completeDailyTask(s, 'moment', NOW), 4);
  assert.equal(G.markKnowledgeTask(s, NOW), 4);
  assert.equal(G.markKnowledgeTask(s, NOW), 0);
  assert.ok(G.dailyTasks(s).every(t => t.done === true));
  // New day resets the task flags so they can be earned again.
  G.refresh(s, NOW + DAY);
  assert.ok(G.dailyTasks(s).every(t => t.done === false));
  assert.equal(G.completeDailyTask(s, 'care', NOW + DAY), 4);
});

test('vigil safety net tops up to the elixir price only when truly stuck', () => {
  const s = pet();
  // Healthy: no vigil.
  assert.equal(G.vigilStatus(s).available, false);
  // Critical window, broke, no elixir: available.
  s.health = 0;
  s.criticalAt = s.updated;
  s.points = 10;
  s.inventory = {};
  const v = G.vigilStatus(s);
  assert.equal(v.available, true);
  assert.equal(v.target, 60);
  assert.equal(G.claimVigil(s, s.updated), null);
  assert.equal(s.points, 60);
  assert.equal(G.vigilStatus(s).available, false); // already used today
  assert.equal(typeof G.claimVigil(s, s.updated), 'string');
  // Even broke again, once-per-day blocks it.
  s.points = 0;
  assert.equal(G.vigilStatus(s).available, false);
  // Owning an elixir or having enough points also disables it.
  const t = pet();
  t.health = 0; t.criticalAt = t.updated; t.points = 0; t.inventory = {};
  t.inventory['revive-elixir'] = 1;
  assert.equal(G.vigilStatus(t).available, false);
  const u = pet();
  u.health = 0; u.criticalAt = u.updated; u.points = 80; u.inventory = {};
  assert.equal(G.vigilStatus(u).available, false);
  // Not critical: unavailable.
  const h = pet();
  assert.equal(G.vigilStatus(h).available, false);
});

test('vigil duration is configurable between 60 and 600 seconds', () => {
  const s = pet();
  s.health = 0; s.criticalAt = s.updated; s.points = 0; s.inventory = {};
  assert.equal(G.vigilStatus(s).seconds, 150);
  G.configureVigil(90);
  assert.equal(G.vigilStatus(s).seconds, 90);
  G.configureVigil(60);
  G.configureVigil(600);
  // Out of range values are rejected, previous value kept.
  for (const bad of [59, 601, 0, -60, 150.5, '120', NaN]) {
    assert.throws(() => G.configureVigil(bad));
  }
  assert.equal(G.vigilStatus(s).seconds, 600);
  G.configureVigil(150);
  assert.equal(G.vigilStatus(s).seconds, 150);
});

test('nanny babysitting fee: charges per hour, pauses when off, stops when broke', () => {
  const s = pet();
  s.points = 100;
  G.nannyStart(s, NOW);
  assert.equal(G.nannyCharge(s, NOW + 30 * 60000).charged, 5); // 10 / hour => 5 per half hour
  assert.equal(s.points, 95);
  assert.equal(G.nannyCharge(s, NOW + 60 * 60000).charged, 5); // another half hour
  assert.equal(s.points, 90);
  // While stopped, the clock does not accrue.
  G.nannyStop(s);
  assert.equal(G.nannyCharge(s, NOW + 120 * 60000).charged, 0);
  assert.equal(s.points, 90);
  // Restart accrues only from now, not the off gap.
  G.nannyStart(s, NOW + 120 * 60000);
  assert.equal(G.nannyCharge(s, NOW + 180 * 60000).charged, 10);
  assert.equal(s.points, 80);
  // Pause (e.g. a manual task is running) skips ahead without charging.
  G.nannyPause(s, NOW + 240 * 60000);
  assert.equal(G.nannyCharge(s, NOW + 240 * 60000).charged, 0);
  // Broke: pay only what remains, then stop.
  s.points = 3;
  const r = G.nannyCharge(s, NOW + 300 * 60000);
  assert.equal(r.insufficient, true);
  assert.equal(s.points, 0);
  assert.equal(s.nannyAt, null);
});

test('nanny care does not add points or fill the daily care cap', () => {
  const s = pet();
  s.needs = [20, 100, 100, 100];
  s.lastCare = { food: NOW - 60000 };
  s.inventory['cat-milk'] = 4;
  s.daily.earned = 0;
  const before = s.points;
  const r = G.nanny(s, NOW);
  assert.equal(r.cared.length, 1);
  assert.equal(s.points, before); // no care points from the nanny
  assert.equal(s.daily.earned, 0);
});

test('price overrides apply globally, validate values and reset to defaults', () => {
  const base = G.basePrices();
  const milk = () => G.catalog.find(p => p.id === 'cat-milk').price;
  assert.equal(milk(), base['cat-milk']);
  G.applyPriceOverrides({ 'cat-milk': 999, 'revive-elixir': 80, nope: 5, 'cat-clean': -3 });
  assert.equal(milk(), 999);
  assert.equal(G.catalog.find(p => p.id === 'revive-elixir').price, 80);
  assert.equal(G.catalog.find(p => p.id === 'cat-clean').price, base['cat-clean']);
  // Buying uses the overridden price.
  const s = pet();
  s.points = 1000;
  assert.equal(G.buy(s, 'cat-milk', NOW), null);
  assert.equal(s.points, 1);
  // Invalid override falls back to the built-in default.
  G.applyPriceOverrides({ 'cat-milk': 0 });
  assert.equal(milk(), base['cat-milk']);
  // Empty map restores all defaults.
  G.applyPriceOverrides({});
  assert.equal(milk(), base['cat-milk']);
});

test('sleep: a finished rest puts pet to sleep and blocks all care', () => {
  const s = pet('baby');
  assert.equal(s.sleepAt, null);
  s.needs[3] = 55; // tired enough that the rest leaves drowsiness to sleep on
  complete(s, 'energy');
  assert.ok(s.sleepAt !== null, 'pet falls asleep after a comforting rest');
  assert.equal(s.lastWakeAt, null);
  // All care actions are gently blocked while asleep.
  for (const id of ['food', 'clean', 'mood', 'energy']) {
    const block = G.careBlock(s, id);
    assert.ok(typeof block === 'string' && block.includes('睡'), `${id} blocked while asleep`);
    assert.ok(typeof G.begin(s, id, null, NOW + 60) === 'string', `${id} begin refused while asleep`);
  }
  const stt = G.sleepStatus(s, NOW + 120);
  assert.equal(stt.asleep, true);
  assert.ok(stt.label.includes('睡'));
});

test('sleep: energy recovers faster at night and needs still decay', () => {
  const NIGHT = new Date(2026, 0, 31, 23).getTime();
  G.configureNight({ enabled: true, start: 22, end: 6 });
  const s = G.adopt(G.create(NIGHT - 5000), 'cat', NIGHT - 4000);
  s.needs[3] = 50;
  s.sleepAt = s.updated; // asleep: rest already finished, energy mid-recovery
  const food0 = s.needs[0];
  G.refresh(s, NIGHT + 2 * HOUR);
  assert.ok(Math.abs(s.needs[3] - 70) < 0.5, 'night sleep recovers +10 per hour');
  assert.ok(s.needs[0] < food0, 'hunger still decays while asleep');
  G.configureNight({ enabled: false, start: 22, end: 6 });
});

test('sleep: pet wakes on its own once energy is full', () => {
  const s = pet('cat');
  s.needs[3] = 55;
  complete(s, 'energy');
  assert.ok(G.isAsleep(s));
  s.needs[3] = 99.5;
  G.refresh(s, NOW + 3 * HOUR);
  assert.equal(s.sleepAt, null, 'auto-wake at full energy');
  assert.equal(s.needs[3], 100);
  assert.ok(s.logs.some(l => l.text.includes('睡饱了')), 'logs the natural wake-up');
  assert.equal(G.isAsleep(s), false);
});

test('sleep: wake() ends the nap and lifts the care lock', () => {
  const s = pet('dog');
  s.needs[3] = 55;
  complete(s, 'energy');
  assert.ok(G.isAsleep(s));
  s.needs[3] = 50;
  assert.equal(G.wake(s, NOW + 2 * HOUR), null);
  assert.equal(s.sleepAt, null);
  assert.ok(s.lastWakeAt !== null);
  assert.equal(G.careBlock(s, 'food'), null);
});

test('sleep: awake at night drains energy faster (drowsy)', () => {
  const NIGHT = new Date(2026, 0, 31, 23).getTime();
  G.configureNight({ enabled: true, start: 22, end: 6 });
  const s = G.adopt(G.create(NIGHT - 5000), 'cat', NIGHT - 4000);
  s.needs[3] = 80;
  G.refresh(s, NIGHT + 2 * HOUR);
  assert.ok(Math.abs(s.needs[3] - 50) < 0.05, 'awake at night drains 10*1.5 per hour');
  G.configureNight({ enabled: false, start: 22, end: 6 });
});

test('sleep: health loss is halved while asleep', () => {
  const s = pet('cat');
  s.needs[3] = 55;
  complete(s, 'energy');
  s.needs = [5, 5, 5, 40];
  const h0 = s.health;
  G.refresh(s, NOW + 2 * HOUR);
  assert.ok(s.health > h0 - 3, 'health drains at half rate while asleep');
  assert.ok(s.health < h0, 'still slowly declines when starving');
});

test('sleep: plants never enter the sleep model', () => {
  const s = pet('plant');
  complete(s, 'energy', 'plant-milk');
  assert.equal(s.sleepAt, null, 'fertilising never sleeps the plant');
  assert.equal(G.careBlock(s, 'food'), null);
  assert.equal(G.isAsleep(s), false);
});

test('sleep: critical care outranks the nap block', () => {
  const s = pet('baby');
  s.needs[3] = 55;
  complete(s, 'energy');
  assert.ok(G.isAsleep(s));
  s.criticalAt = NOW + 1;
  assert.equal(G.careBlock(s, 'food'), `${G.petName(s)}病危了，先用安心药箱或回春灵药挽回`);
});

test('sleep: nanny pauses billing and care while the pet sleeps', () => {
  const s = pet('baby');
  s.points = 2000;
  G.nannyStart(s, NOW + 1000);
  s.needs[3] = 55;
  complete(s, 'energy');
  s.needs[3] = 50;
  const points0 = s.points;
  const r = G.nanny(s, NOW + 2 * HOUR);
  assert.equal(r.cared.length, 0, 'sitter does not wake the pet to feed it');
  assert.equal(s.points, points0, 'no babysitting fee while asleep');
  G.nannyStop(s);
});

test('rest days: config validation', () => {
  assert.throws(() => G.configureRestDays({ enabled: 'yes', strength: 'slow', dates: [] }));
  assert.throws(() => G.configureRestDays({ enabled: true, strength: 'fast', dates: [] }));
  assert.throws(() => G.configureRestDays({ enabled: true, strength: 'slow', dates: ['not-a-date'] }));
  assert.throws(() => G.configureRestDays({ enabled: true, strength: 'slow', dates: ['2026-13-40'] }));
  G.configureRestDays({ enabled: false, strength: 'slow', dates: [] });
});

test('rest days: weekends and marked days barely drain needs', () => {
  const SAT = new Date(2026, 10, 28, 0).getTime();    // Saturday 00:00
  const SAT_PM = new Date(2026, 10, 28, 12).getTime(); // 12h later
  const MON = new Date(2026, 10, 30, 8).getTime();    // Monday 08:00
  G.configureNight({ enabled: false, start: 22, end: 6 });
  G.configureRestDays({ enabled: true, strength: 'slow', dates: [] });
  const base = pet('cat', SAT);
  base.needs = [100, 100, 100, 100];
  G.refresh(base, SAT_PM);
  assert.ok(Math.abs(base.needs[0] - (100 - 12 * 0.1 * 15)) < 0.05, `slow weekend drains ~10%, got ${base.needs[0]}`);
  G.configureRestDays({ enabled: true, strength: 'pause', dates: [] });
  const paused = pet('cat', SAT);
  paused.needs = [100, 100, 100, 100];
  G.refresh(paused, SAT_PM);
  assert.equal(paused.needs[0], 100, 'pause weekend freezes needs completely');
  // A weekday still drains at full speed.
  G.configureRestDays({ enabled: true, strength: 'pause', dates: [] });
  const mon = pet('cat', MON);
  mon.needs = [100, 100, 100, 100];
  G.refresh(mon, new Date(2026, 10, 30, 20).getTime());
  assert.ok(mon.needs[0] < 100, `weekday drains normally, got ${mon.needs[0]}`);
  // Custom marked day: a Monday counts as rest when the player marks it.
  G.configureRestDays({ enabled: true, strength: 'pause', dates: ['2026-11-30'] });
  const marked = pet('cat', MON);
  marked.needs = [100, 100, 100, 100];
  G.refresh(marked, new Date(2026, 10, 30, 20).getTime());
  assert.equal(marked.needs[0], 100, 'marked weekday freezes too');
  // Health recovery still runs on real time during a paused rest day.
  marked.needs = [80, 80, 80, 80];
  marked.health = 50;
  const before = marked.health;
  G.refresh(marked, new Date(2026, 10, 30, 22).getTime());
  assert.ok(marked.health > before, 'health recovers in real time on rest days');
  G.configureRestDays({ enabled: false, strength: 'slow', dates: [] });
});

test('rest days: night rate and rest rate stack', () => {
  // Saturday 00:30-02:30: night window 22-06 AND a rest day.
  G.configureNight({ enabled: true, start: 22, end: 6 });
  G.configureRestDays({ enabled: true, strength: 'slow', dates: [] });
  const s = pet('cat', new Date(2026, 10, 28, 0, 30).getTime());
  s.needs = [100, 100, 100, 100];
  G.refresh(s, new Date(2026, 10, 28, 2, 30).getTime());
  assert.ok(s.needs[0] > 97, `night+rest stacks to a crawl, got ${s.needs[0]}`);
  G.configureNight({ enabled: false, start: 22, end: 6 });
  G.configureRestDays({ enabled: false, strength: 'slow', dates: [] });
});

test('statutory holidays are recognised without manual marking', () => {
  G.configureRestDays({ enabled: true, strength: 'slow', dates: [] });
  const at = iso => new Date(iso + 'T12:00:00').getTime();
  // 2025: Spring Festival Jan 29, National Day Oct 2, Mid Autumn Oct 6
  assert.equal(G.isRestDayMs(at('2025-01-29')), true);
  assert.equal(G.isRestDayMs(at('2025-10-02')), true);
  assert.equal(G.isRestDayMs(at('2025-10-06')), true);
  assert.equal(G.isRestDayMs(at('2025-10-08')), false);
  assert.equal(G.restDayReason(at('2025-01-29')), '春节');
  assert.equal(G.restDayReason(at('2026-06-19')), '端午');
  // Weeks beyond the table fall back to fixed-date holidays only
  assert.equal(G.isRestDayMs(at('2041-10-01')), true);
  assert.equal(G.isRestDayMs(at('2041-01-30')), false);
});

test('rest-day sources can be turned off independently', () => {
  const at = iso => new Date(iso + 'T12:00:00').getTime();
  // Old saves omit auto/weekends/remind: defaults keep both sources on
  G.configureRestDays({ enabled: true, strength: 'pause', dates: [] });
  assert.equal(G.isRestDayMs(at('2025-10-02')), true);
  // Holidays only, weekends off
  G.configureRestDays({ enabled: true, strength: 'pause', dates: [], auto: true, weekends: false });
  assert.equal(G.isRestDayMs(at('2025-10-02')), true);   // National Day
  assert.equal(G.isRestDayMs(at('2025-10-04')), false);  // Saturday
  // Manual only
  G.configureRestDays({ enabled: true, strength: 'pause', dates: ['2025-10-09'], auto: false, weekends: false });
  assert.equal(G.isRestDayMs(at('2025-10-02')), false);
  assert.equal(G.isRestDayMs(at('2025-10-09')), true);
});

test('upcoming rest days feed the advance reminder', () => {
  const at = iso => new Date(iso + 'T12:00:00').getTime();
  G.configureRestDays({ enabled: true, strength: 'slow', dates: [], weekends: false, auto: true });
  const list = G.upcomingRestDays(at('2025-09-29'), 7);
  assert.ok(list.some(u => u.iso === '2025-10-01' && u.reason === '国庆节'));
  assert.ok(list.some(u => u.iso === '2025-10-06' && u.reason === '中秋'));
  assert.ok(!list.some(u => u.offset > 7));
  // Remind settings normalise invalid values
  G.configureRestDays({ enabled: true, strength: 'slow', dates: [], remind: { enabled: true, days: 42 } });
  G.configureRestDays({ enabled: false, strength: 'slow', dates: [] });
});

test('low energy: play blocked, touch lulls to sleep, moments stay gentle', () => {
  for (const type of ['cat', 'dog', 'baby']) {
    const s = pet(type, 0);
    s.needs[3] = 0; // exhausted
    // Play is blocked with a hint to rest first.
    assert.match(G.careBlock(s, 'mood'), /困得眼睛都睁不开了/);
    assert.match(G.begin(s, 'mood', null, s.updated), /先安抚它睡一觉/);
    // Other care (feeding, rest) still works so the player is never stuck.
    assert.equal(G.careBlock(s, 'energy'), null);
    assert.equal(G.careBlock(s, 'food'), null);
    // A touch on the verge of sleep lulls it to sleep (once).
    const r = G.touch(s, s.updated);
    assert.equal(r.rewarded, true);
    assert.match(r.message, /困得迷迷糊糊/);
    assert.equal(G.isAsleep(s), true, type + ' fell asleep from the touch');
    // Touching a sleeper does not wake it and yields nothing.
    const asleep = G.touch(s, s.updated + 1000);
    assert.equal(asleep.rewarded, false);
    assert.match(asleep.message, /没有醒/);
    assert.equal(G.isAsleep(s), true);
    G.wake(s, s.updated + 2000);
    assert.equal(G.isAsleep(s), false);
  }
  // A plant's "mood" (sunbath) ignores the energy gate and touch never sleeps.
  const planty = pet('plant', 0);
  planty.needs[3] = 0;
  assert.equal(G.careBlock(planty, 'mood'), null);
  assert.equal(G.touch(planty, planty.updated).rewarded, true);
  assert.equal(planty.sleepAt, null);
});

test('low energy: drowsy moments skip strenuous bids until nothing is left', () => {
  const s = pet('cat', 0);
  const strenuous = m => ['pounce', 'spin', 'run', 'dig', 'roll', 'kick', 'flip'].includes(m.habit);
  s.needs[3] = 12; // drowsy
  let last = null, tries = 0;
  while (tries++ < 40) {
    const m = G.startMoment(s, s.updated + tries * 70000, (tries * 7) % 10 / 10);
    if (m) { assert.ok(!strenuous(m), 'drowsy moment must be gentle: ' + m.id); last = m.habit; }
    s.momentLastId = m ? m.id : null;
  }
  // Wide awake (energy restored) the full pool is available again.
  s.needs[3] = 80;
  const m = G.startMoment(s, s.updated + 99000000, 0.5);
  assert.ok(m && m.id);
  // Drowsy with every gentle id recently used still picks gentle (not pool fallback).
  s.needs[3] = 12;
  const gentleIds = G.moments('cat').filter(x => !strenuous(x));
  for (let i = 0; i < gentleIds.length; i++) {
    s.momentLastId = gentleIds[i].id;
    const m2 = G.startMoment(s, s.updated + 100000000 + i * 70000, (i * 3 + 1) % 10 / 10);
    if (m2) assert.ok(!strenuous(m2), 'fallback must stay gentle: ' + m2.id);
  }
});

test('sleeping moments: dream bids only while asleep, awake bids only while awake', () => {
  for (const type of ['cat', 'dog', 'baby']) {
    const s = pet(type, 0);
    const ids = G.moments(type).map(m => m.id);
    const dreamIds = G.moments(type).filter(m => m.asleep).map(m => m.id);
    assert.ok(dreamIds.length, type + ' has dream moments');
    // Awake: never a dream bid, even sampled many times.
    for (let i = 0; i < 30; i++) {
      const m = G.startMoment(s, s.updated + i * 70000, (i * 3 + 1) % 10 / 10);
      if (m) assert.ok(!dreamIds.includes(m.id), type + ' awake got a dream moment: ' + m.id);
    }
    // Asleep: only dream bids (and their gentle filter, e.g. dog-dream's run habit).
    // Reach sleep the real way: an exhausted pet is lulled by a touch.
    s.needs[3] = 0;
    G.touch(s, s.updated + 190000);
    assert.equal(G.isAsleep(s), true, type + ' asleep after touch lull');
    s.momentDueAt = s.updated; // let the very next tick fire a moment
    let got = 0;
    for (let i = 0; i < 30; i++) {
      const m = G.startMoment(s, s.updated + 200000 + i * 70000, (i * 7 + 2) % 10 / 10);
      if (m) { assert.ok(dreamIds.includes(m.id), type + ' asleep got an awake moment: ' + m.id); got++; }
    }
    assert.ok(got > 0, type + ' still offers dream moments while asleep');
    // Missing a dream does not cost bond; an awake miss still does.
    s.bond = 50;
    s.momentLastId = dreamIds[0];
    G.resolveMoment(s, s.updated + 300000, 'miss', 0.5);
    assert.ok(s.bond > 49.5, type + ' dream miss keeps bond, got ' + s.bond);
    // Dreams also come sparsely: the next bid is 40-90 minutes away, not 10-25.
    assert.ok(s.momentDueAt - (s.updated + 300000) >= 40 * 60 * 1000, type + ' dream rescheduled sparsely');
    G.wake(s, s.updated + 310000);
    s.needs[3] = 60;
    s.momentLastId = G.moments(type).find(m => !m.asleep).id;
    G.resolveMoment(s, s.updated + 320000, 'miss', 0.5);
    assert.ok(s.bond < 49.5, type + ' awake miss still costs bond, got ' + s.bond);
  }
  // Plants never sleep: their pool is unchanged and touch is unaffected.
  const planty = pet('plant', 0);
  assert.equal(G.moments('plant').length, 0);
  assert.equal(G.isAsleep(planty), false);
});

test('satisfied needs: gentle block copy and fullAt thresholds per action', () => {
  // fullAt per need: food 80, clean 95, mood 95, energy 80.
  for (const type of ['cat', 'dog', 'baby']) {
    const s = pet(type, 0);
    s.needs = [95, 95, 95, 95];
    const foodBlock = G.careBlock(s, 'food');
    assert.match(foodBlock, /吃得饱饱的/);
    assert.equal(typeof G.begin(s, 'food', 'cat-milk', s.updated), 'string');
    const energyBlock = G.careBlock(s, 'energy');
    assert.match(energyBlock, /精力充沛/);
    assert.equal(typeof G.begin(s, 'energy', null, s.updated), 'string');
    assert.equal(G.careOptions(s).map(a => a.fullAt).join(','), '80,95,95,80');
  }
  // Threshold edges: 79 food and 94 mood/clean pass, 80/95 block.
  const s = pet('cat', 0);
  s.needs = [79, 94, 94, 79];
  for (const id of ['food', 'clean', 'mood', 'energy']) assert.equal(G.careBlock(s, id), null);
  s.needs = [80, 95, 95, 80];
  for (const id of ['food', 'clean', 'mood', 'energy']) {
    const msg = G.careBlock(s, id);
    assert.ok(typeof msg === 'string' && msg.length > 5, id + ' satisfied copy');
  }
  // A mid-task card is never blocked by satisfaction: its action is running.
  s.needs = [79, 94, 50, 79];
  assert.equal(G.begin(s, 'mood', null, s.updated), null);
  s.needs[2] = 95;
  assert.equal(G.careBlock(s, 'mood'), null, 'in-progress mood task is not blocked');
  // Sleeping and satisfied: sleep copy wins.
  s.needs = [95, 95, 95, 60];
  s.sleepAt = s.updated;
  assert.match(G.careBlock(s, 'food'), /正睡得香/);
  // Plant copies mention water/light/nutrients instead of food/mood.
  const plant = pet('plant', 0);
  plant.needs = [95, 95, 95, 95];
  assert.match(G.careBlock(plant, 'food'), /水分充足/);
  assert.match(G.careBlock(plant, 'energy'), /养分充足/);
});

test('coupled needs move with each care action (plants exempt)', () => {
  // Mood: play spends energy and hunger.
  const s = pet('cat', 0);
  s.needs = [60, 60, 30, 60]; s.health = 100;
  complete(s, 'mood', null, s.updated);
  assert.equal(s.needs[2], Math.min(100, 30 + 35)); // main gain only
  assert.equal(s.needs[3], 50, 'play spent 10 energy');
  assert.equal(s.needs[0], 54, 'play spent 6 food');
  assert.ok(s.logs.some(l => /玩得尽兴/.test(l.text)));
  // Clamps at zero never overshoot: energy just above LOW_ENERGY can still
  // start a play, and the coupled -10 drop leaves only the drain's change.
  // The low-mood care cooldown is 60s, so step a minute forward first.
  const later = s.updated + 61000;
  s.task = null;
  s.needs = [60, 60, 30, 12];
  complete(s, 'mood', null, later);
  assert.ok(s.needs[3] < 2.5, 'play dropped energy to near zero: ' + s.needs[3]);
  assert.ok(s.needs[3] >= 0);
  // Food: a meal lifts mood and energy.
  const t = pet('cat', 0);
  t.needs = [30, 60, 40, 30]; t.health = 100;
  complete(t, 'food', 'cat-milk', t.updated);
  assert.equal(t.needs[2], 46, 'meal lifted mood by 6');
  assert.equal(t.needs[3], 30 + 5 + 4, 'meal lifted energy by 4 (plus milk gain)');
  // Clean: tidy surroundings lift the mood a little.
  const u = pet('cat', 0);
  u.needs = [60, 30, 40, 60]; u.health = 100;
  complete(u, 'clean', 'cat-clean', u.updated);
  assert.equal(u.needs[2], 43, 'clean lifted mood by 3');
  // Energy: rest empties the tummy and slightly unsettles the nest.
  const v = pet('cat', 0);
  v.needs = [60, 60, 60, 50]; v.health = 100;
  complete(v, 'energy', null, v.updated);
  assert.equal(v.needs[0], 56, 'rest spent 4 food');
  assert.equal(v.needs[1], 57, 'rest spent 3 clean');
  assert.ok(v.sleepAt !== null);
  // Plants have no coupled needs.
  const w = pet('plant', 0);
  w.needs = [60, 60, 60, 60]; w.health = 100;
  complete(w, 'food', null, w.updated);
  assert.equal(w.needs[2], 60, 'watering does not touch the plant mood need');
  assert.equal(w.needs[3], 60, 'no energy coupling for plants');
});

test('overnight morning greeting on first morning open after a day apart', () => {
  // leftAt is yesterday evening; this morning open greets once.
  const evening = new Date(2026, 0, 30, 22, 30).getTime();
  const morning = new Date(2026, 0, 31, 8, 15).getTime();
  for (const type of ['cat', 'dog', 'baby', 'plant']) {
    const s = pet(type, evening);
    const line = G.morningGreeting(s, evening, morning, 0.5);
    assert.equal(typeof line, 'string', type + ' greets');
    assert.ok(line.length > 4, type + ' line has content');
  }
  // Same day (evening reopen) gets nothing.
  const s = pet('cat', evening);
  assert.equal(G.morningGreeting(s, evening, evening + 3600000, 0.5), null, 'same day is quiet');
  // Afternoon reopen after a day apart is quiet too: mornings only.
  const afternoon = new Date(2026, 0, 31, 15).getTime();
  assert.equal(G.morningGreeting(s, evening, afternoon, 0.5), null, 'afternoon is quiet');
  // Every roll picks a line.
  assert.equal(G.morningGreeting(pet('dog', 0) || pet('dog', evening), evening, morning, 0).length > 0, true);
  assert.equal(G.morningGreeting(pet('baby', evening), evening, morning, 0.99).length > 0, true);
  // Critical pets are spared the small talk.
  const c = pet('cat', evening);
  c.criticalAt = evening;
  assert.equal(G.morningGreeting(c, evening, morning, 0.5), null, 'critical is quiet');
  // Departed or pre-adoption never greet.
  assert.equal(G.morningGreeting(G.create(evening), evening, morning, 0.5), null, 'no adoption, no greeting');
  // A leftAt in the future (corrupt) is ignored, and leftAt must be finite.
  assert.equal(G.morningGreeting(s, morning + 1000, morning, 0.5), null, 'future leftAt ignored');
  assert.equal(G.morningGreeting(s, NaN, morning, 0.5), null, 'NaN leftAt ignored');
});

test('legacy of departed companions survives restart and species change', () => {
  // Reset global tuning state: earlier tests may leave rest days on.
  G.configureRestDays({ enabled: false, strength: 'slow', dates: [] });
  G.configureNight({ enabled: false, start: 22, end: 6 });
  // First playthrough: drive a cat to departure.
  const start = new Date(2026, 0, 31, 12).getTime();
  const s = pet('cat', start);
  s.needs = [0, 0, 0, 0];
  G.refresh(s, s.updated + 40 * HOUR);
  G.refresh(s, s.updated + 25 * HOUR);
  assert.equal(s.status, 'left');
  assert.equal(s.legacy.name, '橘汐', 'leave records the departed name');
  assert.equal(s.legacy.type, 'cat');
  assert.equal(s.legacy.count, 1, 'first departure counts one');
  assert.ok(s.legacy.leftAt <= s.updated);
  // Restart and adopt a dog of a different species: the memory lives on.
  G.restart(s, s.updated + HOUR);
  assert.equal(s.legacy.count, 1, 'restart keeps the legacy');
  assert.equal(s.adopted, false);
  G.adopt(s, 'dog', s.updated, '麦芽');
  assert.equal(s.legacy.count, 1, 'adopt across species keeps the legacy');
  // Second playthrough departs too: the house remembers two.
  let t = s.updated;
  s.needs = [0, 0, 0, 0];
  G.refresh(s, t + 40 * HOUR);
  G.refresh(s, s.updated + 25 * HOUR);
  assert.equal(s.status, 'left');
  assert.equal(s.legacy.name, '麦芽');
  assert.equal(s.legacy.type, 'dog');
  assert.equal(s.legacy.count, 2, 'second departure accumulates');
  // Fresh saves start with no legacy.
  assert.equal(G.create(start).legacy, null, 'new saves have no legacy');
});

test('moments are gated by growth stage', () => {
  // Untagged bids stay available at every age; tagged ones only at their own.
  const s0 = G.momentsAt('cat', 0);
  const s3 = G.momentsAt('cat', 3);
  assert.ok(s0.some(m => m.id === 'cat-nest'), 'stage 0 sees its own bid');
  assert.ok(!s0.some(m => m.id === 'cat-hoard'), 'stage 0 skips the adult bid');
  assert.ok(s3.some(m => m.id === 'cat-hoard'), 'stage 3 sees the adult bid');
  assert.ok(!s3.some(m => m.id === 'cat-nest'), 'stage 3 skips the kitten bid');
  for (const p of [s0, s3]) {
    assert.ok(p.some(m => m.id === 'cat-hiccup'), 'shared bids are always in the pool');
    assert.equal(new Set(p.map(m => m.id)).size, p.length, 'ids stay unique');
  }
  const u0 = G.momentsAt('dog', 0), u3 = G.momentsAt('baby', 3);
  assert.ok(u0.some(m => m.id === 'dog-peek') && !u0.some(m => m.id === 'dog-guard'));
  assert.ok(u3.some(m => m.id === 'baby-seek') && !u3.some(m => m.id === 'baby-milk'));
});

test('startMoment only offers age-appropriate bids', () => {
  const s = pet('cat'); // fresh adoption: stage 0
  const allowed = new Set(G.momentsAt('cat', 0).map(m => m.id));
  let tried = 0;
  for (let i = 0; i < 60; i++) {
    const m = G.startMoment(s, s.momentDueAt, i / 60);
    if (m) {
      tried++;
      assert.ok(allowed.has(m.id), 'offered ' + m.id + ' is not a stage-0 bid');
    }
  }
  assert.ok(tried > 20, 'rolls produced moments: ' + tried);
});
