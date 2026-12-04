(function (root, factory) {
  'use strict';
  const tuning = factory();
  if (typeof module === 'object' && module.exports) module.exports = tuning;
  if (root) root.TUNING = tuning;
})(typeof window === 'object' ? window : null, function () {
  'use strict';

  // Every balance dial in one place: need gates, care coupling, sleep, nanny,
  // moment cadence. engine.js reads these at load, game.js reaches them
  // through the engine's exports. Tune here, nowhere else.

  return Object.freeze({
    // Awake needs decay at this fraction of the daytime rate inside the night window.
    nightRate: 0.5,
    // Pace multipliers offered by the settings screen.
    pace: Object.freeze({ tight: 0.75, normal: 1, relaxed: 1.5 }),
    // Rest-day need drain: nearly frozen on slow days, fully frozen when paused.
    restRates: Object.freeze({ slow: 0.1, pause: 0 }),
    sleep: Object.freeze({
      gainDay: 6,          // energy/hour regained while asleep by day
      gainNight: 10,       // deeper sleep during the night window
      nightDrowsy: 1.5,    // awake energy drains faster at night
      healthShield: 0.5    // asleep time shields health at this fraction
    }),
    // Below lowEnergy a pet is too wiped out to play; touch then lulls it to
    // sleep, and below drowsy high-energy moment events stop.
    lowEnergy: 10,
    drowsy: 15,
    strenuousHabits: Object.freeze(['pounce', 'spin', 'run', 'dig', 'roll', 'kick', 'flip']),
    // Above these a need is fully topped up: the card says so gently and its
    // action is not offered again until the level drops back under the line.
    satisfiedAt: [80, 95, 95, 80],
    // Care is never an isolated event. Each action also nudges the needs it
    // naturally touches. Plants skip this layer.
    coupled: Object.freeze({
      mood:   { deltas: { 3: -10, 0: -6 }, note: '玩得尽兴，开心也是要花力气的。' },
      food:   { deltas: { 2: 6, 3: 4 },    note: '吃饱喝足，心情也跟着舒展了。' },
      clean:  { deltas: { 2: 3 },          note: '收拾利索了，心里也松快了。' },
      energy: { deltas: { 0: -4, 1: -3 },  note: '歇足了，肚子也腾出地方来了。' }
    }),
    // Nanny charges this many points per real hour of babysitting.
    nannyRate: 10,
    // Short moment cadence: every 10-25 minutes awake, 40-90 minutes asleep.
    moments: Object.freeze({
      min: 10 * 60 * 1000,
      span: 15 * 60 * 1000,
      sleepMin: 40 * 60 * 1000,
      sleepSpan: 50 * 60 * 1000,
      window: 10000
    }),
    // Dye hues the little shop can recolour accessories into.
    dye: Object.freeze({ hues: [0, 30, 200], names: ['本色', '暖调', '冷调'] }),
    // The overnight greeting only shows on a first morning open (local time).
    morning: Object.freeze({ start: 5, end: 11 })
  });
});
