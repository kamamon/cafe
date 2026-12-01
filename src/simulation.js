/**
 * KOMOREBI cafe's deterministic, browser-independent simulation.
 * All amounts are yen; stock units are the portions printed in INGREDIENTS.
 * Purchases affect cash on ordering. Used stock affects operating profit when
 * cooking starts. These two accounts intentionally remain separate.
 */

export const INGREDIENTS = Object.freeze({
  beans: { name: 'コーヒー豆', unit: '杯分', cost: 45, pack: 10 },
  milk: { name: 'ミルク', unit: '杯分', cost: 35, pack: 10 },
  matcha: { name: '抹茶', unit: '杯分', cost: 50, pack: 8 },
  bread: { name: '食パン', unit: '枚', cost: 35, pack: 12 },
  butter: { name: 'バター', unit: '食分', cost: 20, pack: 10 },
  eggs: { name: 'たまご', unit: '個', cost: 30, pack: 10 },
  greens: { name: 'リーフ', unit: '食分', cost: 35, pack: 8 },
  cake: { name: 'チーズケーキ', unit: '切', cost: 120, pack: 6 },
});

export const MENU = Object.freeze([
  { id: 'coffee', name: 'ハンドドリップ', price: 480, station: 'coffee', duration: 6, recipe: { beans: 1 }, description: '香りを楽しむ、こもれびの定番。', color: '#8c5839', icon: 'coffee' },
  { id: 'latte', name: 'カフェラテ', price: 580, station: 'coffee', duration: 8, recipe: { beans: 1, milk: 1 }, description: 'ふわりとミルクを重ねて。', color: '#d8b88b', icon: 'cup' },
  { id: 'matcha', name: '抹茶ラテ', price: 620, station: 'coffee', duration: 7, recipe: { matcha: 1, milk: 1 }, description: 'ほろ苦い抹茶とやさしい甘さ。', color: '#82a26f', icon: 'leaf' },
  { id: 'toast', name: 'バタートースト', price: 480, station: 'kitchen', duration: 7, recipe: { bread: 1, butter: 1 }, description: '焼きたて、外はさくっと。', color: '#d7a15e', icon: 'toast' },
  { id: 'sandwich', name: 'たまごサンド', price: 720, station: 'kitchen', duration: 10, recipe: { bread: 2, eggs: 1, greens: 1 }, description: 'たまごとリーフの軽いランチ。', color: '#e2bc55', icon: 'sandwich' },
  { id: 'cake', name: 'チーズケーキ', price: 560, station: 'kitchen', duration: 4, recipe: { cake: 1 }, description: 'しっとり濃厚な一切れ。', color: '#e6c887', icon: 'cake' },
]);

export const OPEN_MINUTE = 9 * 60;
export const CLOSE_MINUTE = 18 * 60;
export const MINUTES_PER_SECOND = 1.2;
export const DAILY_EXPENSE = 1200;
export const SAVE_VERSION = 1;

const MENUS = new Map(MENU.map((item) => [item.id, item]));
const NAMES = ['アオイ', 'ハル', 'ミナ', 'ソウタ', 'ナギ', 'ユイ', 'レイ', 'ヒナ', 'コウ', 'サキ', 'リツ', 'カエデ'];
const PHASES = new Set(['prep', 'open', 'closing', 'closed']);
const CUSTOMER_STATES = new Set(['arriving', 'waiting', 'ordered', 'eating', 'paying', 'leaving']);
const TOTAL_KEYS = ['startCash', 'revenue', 'tips', 'ingredientCost', 'expenses', 'expensesPaid', 'procurement', 'served', 'paid', 'lost', 'waste', 'cleaned', 'ratingTotal', 'ratingCount', 'debtPaid'];
const clone = (value) => JSON.parse(JSON.stringify(value));
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const zeroStock = () => Object.fromEntries(Object.keys(INGREDIENTS).map((id) => [id, 0]));
const result = (ok, message, data = {}) => ({ ok, message, ...data });
const validNumber = (value, min = 0, max = 1e12) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const validInteger = (value, min = 0, max = 1e12) => validNumber(value, min, max) && Number.isSafeInteger(value);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validStock = (stock) => isRecord(stock)
  && Object.keys(stock).length === Object.keys(INGREDIENTS).length
  && Object.keys(INGREDIENTS).every((id) => validInteger(stock[id], 0, 1e8));

function newTotals(cash) {
  return { startCash: cash, revenue: 0, tips: 0, ingredientCost: 0, expenses: 0, expensesPaid: 0, procurement: 0, served: 0, paid: 0, lost: 0, waste: 0, cleaned: 0, ratingTotal: 0, ratingCount: 0, debtPaid: 0 };
}

function initialState() {
  return {
    day: 1,
    phase: 'prep',
    minute: OPEN_MINUTE,
    elapsed: 0,
    cash: 18000,
    debt: 0,
    reputation: 4.2,
    inventory: { beans: 14, milk: 14, matcha: 8, bread: 16, butter: 12, eggs: 8, greens: 8, cake: 8 },
    customers: [],
    jobs: { coffee: null, kitchen: null },
    hand: null,
    dirtyTables: [],
    totals: newTotals(18000),
    history: [],
    purchaseBudget: 5000,
    purchaseSpent: 0,
    pendingDelivery: zeroStock(),
    lastDelivery: zeroStock(),
    nextArrival: 28,
    nextCustomerId: 1,
    guestsSpawned: 0,
    lifetimeServed: 0,
    lifetimeRevenue: 0,
    seed: 246813579,
  };
}

/** A save must be internally usable; do not silently mint stock/cash to repair it. */
function validateState(s) {
  const fail = () => { throw new Error('セーブデータの形式が正しくありません。'); };
  if (!isRecord(s) || !PHASES.has(s.phase)) fail();
  if (!validInteger(s.day, 1, 100000) || !validInteger(s.cash) || !validInteger(s.debt)) fail();
  if (!validNumber(s.minute, OPEN_MINUTE, CLOSE_MINUTE) || !validNumber(s.elapsed, 0, 1e8) || !validNumber(s.reputation, 0, 5)) fail();
  if (!validInteger(s.purchaseBudget) || !validInteger(s.purchaseSpent) || s.purchaseSpent > s.purchaseBudget) fail();
  if (!validInteger(s.nextCustomerId, 1) || !validInteger(s.guestsSpawned) || !validInteger(s.lifetimeServed) || !validInteger(s.lifetimeRevenue)) fail();
  if (!validInteger(s.seed, 0, 0xffffffff) || !validNumber(s.nextArrival, 0, 1000)) fail();
  for (const stock of [s.inventory, s.pendingDelivery, s.lastDelivery]) if (!validStock(stock)) fail();
  if (!isRecord(s.totals)) fail();
  for (const key of TOTAL_KEYS) {
    if (key === 'ratingTotal' ? !validNumber(s.totals[key]) : !validInteger(s.totals[key])) fail();
  }
  if (s.totals.paid > s.totals.served || s.totals.ratingCount !== s.totals.paid || s.totals.expensesPaid > s.totals.expenses || s.totals.procurement !== s.purchaseSpent) fail();
  if (s.cash !== s.totals.startCash + s.totals.revenue + s.totals.tips - s.totals.expensesPaid - s.totals.procurement - s.totals.debtPaid) fail();
  if (!isRecord(s.jobs) || Object.keys(s.jobs).some((id) => !['coffee', 'kitchen'].includes(id))) fail();
  for (const station of ['coffee', 'kitchen']) {
    const job = s.jobs[station];
    if (job === null) continue;
    if (!isRecord(job) || MENUS.get(job.menuId)?.station !== station || !validNumber(job.total, 1, 60) || !validNumber(job.remaining, 0, job.total) || typeof job.ready !== 'boolean') fail();
    if (job.ready !== (job.remaining === 0)) fail();
  }
  if (s.hand !== null && (!isRecord(s.hand) || !MENUS.has(s.hand.menuId))) fail();
  if (!Array.isArray(s.dirtyTables) || new Set(s.dirtyTables).size !== s.dirtyTables.length || s.dirtyTables.some((id) => !validInteger(id, 1, 4))) fail();
  if (!Array.isArray(s.customers) || s.customers.length > 12) fail();
  const ids = new Set();
  const occupied = new Set();
  for (const c of s.customers) {
    if (!isRecord(c) || typeof c.id !== 'string' || !/^c[1-9]\d*$/.test(c.id) || !validInteger(Number(c.id.slice(1)), 1, s.nextCustomerId - 1) || ids.has(c.id) || !validInteger(c.table, 1, 4) || !MENUS.has(c.menuId) || !CUSTOMER_STATES.has(c.status)) fail();
    if (typeof c.name !== 'string' || c.name.length > 40 || /[<>]/.test(c.name)) fail();
    for (const key of ['waitRemaining', 'waitTotal', 'arrivalRemaining', 'eatRemaining', 'leaveRemaining', 'timeWaited']) if (!validNumber(c[key], 0, 1e6)) fail();
    if (!validNumber(c.rating, 0, 5) || !validNumber(c.patienceFactor, 0.5, 2) || !validInteger(c.style, 0, 5)) fail();
    if (c.waitRemaining > c.waitTotal) fail();
    if (c.status !== 'leaving') {
      if (occupied.has(c.table) || s.dirtyTables.includes(c.table)) fail();
      occupied.add(c.table);
    }
    ids.add(c.id);
  }
  if (['prep', 'closed'].includes(s.phase) && (s.customers.length || s.hand || s.jobs.coffee || s.jobs.kitchen)) fail();
  if (!Array.isArray(s.history) || s.history.length > 60) fail();
  for (const h of s.history) {
    if (!isRecord(h) || !validInteger(h.day, 1, s.day)) fail();
    for (const key of ['revenue', 'tips', 'sales', 'ingredientCost', 'expenses', 'cash', 'startCash', 'debt', 'procurement', 'purchaseBudget', 'purchaseSpent', 'served', 'paid', 'lost', 'waste', 'cleaned']) if (!validInteger(h[key])) fail();
    if (!validInteger(h.operatingProfit, -1e12, 1e12) || !validInteger(h.cashChange, -1e12, 1e12) || !validNumber(h.rating, 0, 5) || !validNumber(h.reputation, 0, 5)) fail();
    if (!validStock(h.inventory) || !validStock(h.pendingDelivery)) fail();
  }
  return s;
}

export class CafeSimulation {
  constructor(saved = null) {
    if (saved === null || saved === undefined || saved === '') {
      this.state = initialState();
      return;
    }
    let envelope;
    try { envelope = typeof saved === 'string' ? JSON.parse(saved) : clone(saved); }
    catch { throw new Error('セーブデータを読み込めませんでした。'); }
    if (!isRecord(envelope) || envelope.version !== SAVE_VERSION) throw new Error('対応していないセーブデータです。');
    this.state = validateState(clone(envelope.state));
  }

  serialize() {
    return JSON.stringify({ version: SAVE_VERSION, state: this.state });
  }

  _random() {
    this.state.seed = (Math.imul(this.state.seed, 1664525) + 1013904223) >>> 0;
    return this.state.seed / 4294967296;
  }

  availableServings(menuId) {
    const menu = MENUS.get(menuId);
    if (!menu) return 0;
    return Math.min(...Object.entries(menu.recipe).map(([id, amount]) => Math.floor(this.state.inventory[id] / amount)));
  }

  /** Helps the UI explain a depleted business without silently granting money. */
  getRecoveryStatus() {
    const s = this.state;
    const projected = Object.fromEntries(Object.keys(INGREDIENTS).map((id) => [id, s.inventory[id] + s.pendingDelivery[id]]));
    const canSellNow = MENU.some((menu) => this.availableServings(menu.id) > 0);
    const canSellTomorrow = MENU.some((menu) => Object.entries(menu.recipe).every(([id, amount]) => projected[id] >= amount));
    const minimumRestockCost = Math.min(...MENU.map((menu) => Object.entries(menu.recipe).reduce((total, [id, amount]) => {
      const ingredient = INGREDIENTS[id];
      return total + Math.ceil(Math.max(0, amount - projected[id]) / ingredient.pack) * ingredient.pack * ingredient.cost;
    }, 0)));
    const canAffordRestock = s.cash >= minimumRestockCost;
    const canContinue = canSellNow || canSellTomorrow || canAffordRestock;
    return { canSellNow, canSellTomorrow, minimumRestockCost, canAffordRestock, canContinue, stranded: ['prep', 'closed'].includes(s.phase) && !canContinue };
  }

  openDay() {
    if (this.state.phase !== 'prep') return result(false, '開店できるのは営業準備中だけです。');
    this.state.phase = 'open';
    this.state.minute = OPEN_MINUTE;
    this.state.nextArrival = this.state.day === 1 ? 28 : 21;
    this._spawnCustomer();
    return result(true, `${this.state.day}日目の営業をはじめました。最初のお客さまをお迎えしましょう。`);
  }

  requestClosing() {
    if (this.state.phase !== 'open') return result(false, 'いまは新規受付を終了できません。');
    this.state.phase = 'closing';
    return result(true, '新規受付を終了しました。店内のお客さまの対応を終えたら精算しましょう。');
  }

  _spawnCustomer() {
    const s = this.state;
    const available = [1, 2, 3, 4].filter((table) => !s.dirtyTables.includes(table) && !s.customers.some((c) => c.table === table && c.status !== 'leaving'));
    const sellable = MENU.filter((m) => this.availableServings(m.id) > 0);
    if (!available.length || !sellable.length || s.phase !== 'open') return false;
    const tutorialMenus = ['coffee', 'toast', 'latte', 'matcha', 'sandwich', 'cake'];
    const preferred = s.day === 1 ? tutorialMenus[s.guestsSpawned] : null;
    const menu = sellable.find((m) => m.id === preferred) || sellable[Math.floor(this._random() * sellable.length)];
    const sequence = s.nextCustomerId++;
    const patienceFactor = s.day === 1 ? 1 : 0.9 + this._random() * 0.3;
    const waitTotal = (s.day === 1 ? 210 : 150) * patienceFactor;
    const c = {
      id: `c${sequence}`,
      name: NAMES[(sequence - 1) % NAMES.length],
      table: available[0],
      menuId: menu.id,
      status: 'arriving',
      waitRemaining: waitTotal,
      waitTotal,
      arrivalRemaining: 5,
      eatRemaining: 0,
      leaveRemaining: 0,
      timeWaited: 0,
      rating: 0,
      patienceFactor,
      style: (sequence - 1) % 6,
    };
    s.customers.push(c);
    s.guestsSpawned++;
    return c;
  }

  /** Real elapsed seconds. Substeps preserve timed transitions after a long frame. */
  tick(dtSeconds) {
    if (!validNumber(dtSeconds, 0, 3600)) return result(false, '経過時間が正しくありません。', { events: [] });
    const events = [];
    if (!['open', 'closing'].includes(this.state.phase) || dtSeconds === 0) return result(true, '', { events });
    let remaining = dtSeconds;
    while (remaining > 1e-8) {
      const step = Math.min(remaining, 0.25);
      this._tickStep(step, events);
      remaining -= step;
    }
    return result(true, '', { events });
  }

  _tickStep(dt, events) {
    const s = this.state;
    s.elapsed += dt;
    s.minute = Math.min(CLOSE_MINUTE, s.minute + dt * MINUTES_PER_SECOND);
    if (s.phase === 'open' && s.minute >= CLOSE_MINUTE - 1e-8) {
      s.minute = CLOSE_MINUTE;
      s.phase = 'closing';
      events.push({ type: 'closing', message: '18:00になりました。新規受付を終了します。' });
    }
    for (const [station, job] of Object.entries(s.jobs)) {
      if (!job || job.ready) continue;
      job.remaining = Math.max(0, job.remaining - dt);
      if (job.remaining < 1e-8) {
        job.remaining = 0;
        job.ready = true;
        events.push({ type: 'dishReady', station, menuId: job.menuId, message: `${MENUS.get(job.menuId).name}ができました。` });
      }
    }
    for (const c of s.customers) {
      if (c.status === 'arriving') {
        c.arrivalRemaining = Math.max(0, c.arrivalRemaining - dt);
        if (c.arrivalRemaining < 1e-8) {
          c.arrivalRemaining = 0;
          c.status = 'waiting';
          events.push({ type: 'customerWaiting', customerId: c.id, table: c.table });
        }
      } else if (['waiting', 'ordered', 'paying'].includes(c.status)) {
        c.waitRemaining = Math.max(0, c.waitRemaining - dt);
        if (c.status !== 'paying') c.timeWaited += dt;
        if (c.waitRemaining <= 0) {
          this._loseCustomer(c);
          events.push({ type: 'customerLost', customerId: c.id, message: `${c.name}さんは待ちきれずに帰ってしまいました。` });
        }
      } else if (c.status === 'eating') {
        c.eatRemaining = Math.max(0, c.eatRemaining - dt);
        if (c.eatRemaining <= 0) {
          c.status = 'paying';
          c.waitTotal = 180;
          c.waitRemaining = c.waitTotal;
          events.push({ type: 'checkoutReady', customerId: c.id, message: `${c.name}さんがお会計を待っています。` });
        }
      } else if (c.status === 'leaving') c.leaveRemaining = Math.max(0, c.leaveRemaining - dt);
    }
    s.customers = s.customers.filter((c) => c.status !== 'leaving' || c.leaveRemaining > 0);
    if (s.phase === 'open') {
      s.nextArrival = Math.max(0, s.nextArrival - dt);
      if (s.nextArrival <= 0) {
        const guest = this._spawnCustomer();
        if (guest) {
          events.push({ type: 'customerArrived', customerId: guest.id, table: guest.table });
          const rush = s.minute >= 690 && s.minute <= 810 ? 0.78 : 1;
          s.nextArrival = Math.max(20, (38 + this._random() * 16 - Math.min(s.day - 1, 7) * 1.4) * rush);
        } else s.nextArrival = 6;
      }
    }
  }

  takeOrder(customerId) {
    const c = this.state.customers.find((guest) => guest.id === customerId);
    if (!c || c.status !== 'waiting') return result(false, 'このお客さまは注文を待っていません。');
    c.status = 'ordered';
    c.waitTotal = (this.state.day === 1 ? 220 : 170) * c.patienceFactor;
    c.waitRemaining = c.waitTotal;
    return result(true, `${c.name}さん：${MENUS.get(c.menuId).name}をお願いします。`, { customer: clone(c), menu: MENUS.get(c.menuId) });
  }

  startCooking(menuId) {
    const s = this.state;
    if (!['open', 'closing'].includes(s.phase)) return result(false, '開店後に調理をはじめられます。');
    const menu = MENUS.get(menuId);
    if (!menu) return result(false, 'メニューが見つかりません。');
    if (s.jobs[menu.station]) return result(false, 'この設備は使用中です。できあがった料理を受け取ってください。');
    const missing = Object.entries(menu.recipe).filter(([id, amount]) => s.inventory[id] < amount);
    if (missing.length) return result(false, `${missing.map(([id]) => INGREDIENTS[id].name).join('・')}の在庫が足りません。`);
    for (const [id, amount] of Object.entries(menu.recipe)) {
      s.inventory[id] -= amount;
      s.totals.ingredientCost += INGREDIENTS[id].cost * amount;
    }
    s.jobs[menu.station] = { menuId, total: menu.duration, remaining: menu.duration, ready: false };
    return result(true, `${menu.name}を準備しています。`, { station: menu.station, duration: menu.duration });
  }

  collectDish(station) {
    const s = this.state;
    if (!['coffee', 'kitchen'].includes(station)) return result(false, '設備が見つかりません。');
    if (s.hand) return result(false, 'トレーがいっぱいです。先に配膳してください。');
    const job = s.jobs[station];
    if (!job) return result(false, '受け取れる料理はありません。');
    if (!job.ready) return result(false, 'まだ準備中です。もう少しお待ちください。');
    s.hand = { menuId: job.menuId };
    s.jobs[station] = null;
    return result(true, `${MENUS.get(s.hand.menuId).name}をトレーにのせました。`, { menuId: s.hand.menuId });
  }

  serve(customerId) {
    const s = this.state;
    const c = s.customers.find((guest) => guest.id === customerId);
    if (!c || c.status !== 'ordered') return result(false, '注文を受けたお客さまに配膳してください。');
    if (!s.hand) return result(false, '料理を受け取ってから配膳してください。');
    if (s.hand.menuId !== c.menuId) return result(false, `ご注文は${MENUS.get(c.menuId).name}です。`);
    c.rating = clamp(5 - c.timeWaited / 75, 1, 5);
    c.status = 'eating';
    c.eatRemaining = 18 + this._random() * 10;
    c.waitRemaining = 0;
    s.hand = null;
    s.totals.served++;
    return result(true, `${c.name}さんに${MENUS.get(c.menuId).name}をお届けしました。`, { rating: c.rating });
  }

  checkout(customerId) {
    const s = this.state;
    const c = s.customers.find((guest) => guest.id === customerId);
    if (!c || c.status !== 'paying') return result(false, 'お会計を待っているお客さまはいません。');
    const menu = MENUS.get(c.menuId);
    const rating = clamp(c.rating - (c.waitTotal - c.waitRemaining) / 150, 1, 5);
    const tip = Math.round(menu.price * Math.max(0, rating - 3.5) * 0.04);
    s.cash += menu.price + tip;
    s.totals.revenue += menu.price;
    s.totals.tips += tip;
    s.totals.paid++;
    s.totals.ratingTotal += rating;
    s.totals.ratingCount++;
    s.lifetimeServed++;
    s.lifetimeRevenue += menu.price + tip;
    s.reputation = clamp(s.reputation * 0.9 + rating * 0.1, 0, 5);
    let debtPayment = 0;
    if (s.debt > 0) {
      debtPayment = Math.min(s.cash, s.debt);
      s.cash -= debtPayment;
      s.debt -= debtPayment;
      s.totals.debtPaid += debtPayment;
    }
    c.status = 'leaving';
    c.leaveRemaining = 4;
    c.waitRemaining = 0;
    this._dirty(c.table);
    return result(true, `${menu.price + tip}円を受け取りました。${tip ? `（チップ ${tip}円）` : ''}${debtPayment ? ` 未払い固定費に ${debtPayment}円を充当しました。` : ''}`, { amount: menu.price + tip, price: menu.price, tip, rating, debtPayment });
  }

  _dirty(table) {
    if (!this.state.dirtyTables.includes(table)) this.state.dirtyTables.push(table);
  }

  _loseCustomer(c) {
    if (c.status === 'leaving') return;
    if (['ordered', 'eating', 'paying'].includes(c.status)) this._dirty(c.table);
    c.status = 'leaving';
    c.leaveRemaining = 4;
    c.waitRemaining = 0;
    this.state.totals.lost++;
    this.state.reputation = Math.max(0, this.state.reputation - 0.08);
  }

  declineOrder(customerId) {
    const c = this.state.customers.find((guest) => guest.id === customerId);
    if (!c || !['waiting', 'ordered'].includes(c.status)) return result(false, 'この注文はお断りできません。');
    this._loseCustomer(c);
    return result(true, '品切れをお伝えしました。在庫は閉店後に発注できます。');
  }

  cleanTable(tableId) {
    const s = this.state;
    if (!validInteger(tableId, 1, 4)) return result(false, 'テーブルが見つかりません。');
    if (!s.dirtyTables.includes(tableId)) return result(false, 'このテーブルはきれいです。');
    if (s.customers.some((c) => c.table === tableId && c.status !== 'leaving')) return result(false, 'まだお客さまが使用中です。');
    s.dirtyTables = s.dirtyTables.filter((id) => id !== tableId);
    s.totals.cleaned++;
    return result(true, `テーブル ${tableId} を片付けました。次のお客さまをご案内できます。`);
  }

  discardHand() {
    if (!this.state.hand) return result(false, 'トレーは空です。');
    this.state.hand = null;
    this.state.totals.waste++;
    return result(true, '料理を片付けました。使用した材料は戻りません。');
  }

  closeDay() {
    const s = this.state;
    if (!['open', 'closing'].includes(s.phase)) return result(false, s.phase === 'closed' ? '本日の精算は完了しています。' : '開店してから精算してください。');
    let unserved = 0;
    for (const c of s.customers) {
      if (c.status !== 'leaving') {
        this._loseCustomer(c);
        unserved++;
      }
    }
    for (const station of ['coffee', 'kitchen']) {
      if (s.jobs[station]) s.totals.waste++;
      s.jobs[station] = null;
    }
    if (s.hand) s.totals.waste++;
    s.hand = null;
    s.customers = [];
    const paid = Math.min(s.cash, DAILY_EXPENSE);
    s.cash -= paid;
    s.debt += DAILY_EXPENSE - paid;
    s.totals.expenses += DAILY_EXPENSE;
    s.totals.expensesPaid += paid;
    s.phase = 'closed';
    const summary = this.getSummary();
    s.history.push(clone(summary));
    if (s.history.length > 60) s.history.shift();
    return result(true, '本日の営業を終了しました。在庫と予算を確認し、明日の仕入れを準備しましょう。', { summary, unserved });
  }

  setBudget(amount) {
    const s = this.state;
    if (!['prep', 'closed'].includes(s.phase)) return result(false, '予算は営業準備中または閉店後に設定できます。');
    if (!validInteger(amount) || amount < s.purchaseSpent) return result(false, '予算は発注済み金額以上の整数で設定してください。');
    if (amount > s.cash + s.purchaseSpent) return result(false, '予算は使える残金の範囲で設定してください。');
    s.purchaseBudget = amount;
    this._refreshHistory();
    return result(true, `仕入れ予算を ${amount.toLocaleString('ja-JP')} 円に設定しました。`);
  }

  quoteOrder(cart) {
    if (!isRecord(cart)) return result(false, '発注内容が正しくありません。', { total: 0, items: [], quantities: zeroStock() });
    const items = [];
    const quantities = zeroStock();
    let total = 0;
    for (const [id, packs] of Object.entries(cart)) {
      const ingredient = INGREDIENTS[id];
      if (!ingredient || !validInteger(packs, 0, 999)) return result(false, '発注数は 0〜999 の整数で指定してください。', { total: 0, items: [], quantities: zeroStock() });
      if (packs === 0) continue;
      const units = packs * ingredient.pack;
      const amount = units * ingredient.cost;
      quantities[id] = units;
      total += amount;
      items.push({ id, name: ingredient.name, packs, units, cost: ingredient.cost, total: amount });
    }
    return result(true, '', { total, items, quantities });
  }

  placeOrder(cart) {
    const s = this.state;
    if (!['prep', 'closed'].includes(s.phase)) return result(false, '発注は営業準備中または閉店後に行えます。');
    const quote = this.quoteOrder(cart);
    if (!quote.ok) return quote;
    if (quote.total === 0) return result(false, '発注する商品を選んでください。');
    if (quote.total > s.cash) return result(false, '残金が足りません。発注数を減らしてください。');
    if (quote.total > s.purchaseBudget - s.purchaseSpent) return result(false, '仕入れ予算を超えています。予算か発注数を見直してください。');
    for (const [id, amount] of Object.entries(quote.quantities)) {
      if (s.inventory[id] + s.pendingDelivery[id] + amount > 1e8) return result(false, '保管できる数量を超えています。');
    }
    s.cash -= quote.total;
    s.purchaseSpent += quote.total;
    s.totals.procurement += quote.total;
    for (const [id, amount] of Object.entries(quote.quantities)) s.pendingDelivery[id] += amount;
    this._refreshHistory();
    return result(true, `${quote.total.toLocaleString('ja-JP')} 円で発注しました。商品は翌朝に届きます。`, { total: quote.total, items: quote.items });
  }

  nextDay() {
    const s = this.state;
    if (s.phase !== 'closed') return result(false, '本日の営業を精算してから翌日に進んでください。');
    this._refreshHistory();
    const delivered = clone(s.pendingDelivery);
    for (const [id, amount] of Object.entries(delivered)) s.inventory[id] += amount;
    s.pendingDelivery = zeroStock();
    s.lastDelivery = delivered;
    s.day++;
    s.phase = 'prep';
    s.minute = OPEN_MINUTE;
    s.elapsed = 0;
    s.customers = [];
    s.jobs = { coffee: null, kitchen: null };
    s.hand = null;
    s.dirtyTables = [];
    s.totals = newTotals(s.cash);
    s.purchaseSpent = 0;
    s.purchaseBudget = Math.min(s.cash, s.purchaseBudget);
    s.nextArrival = 21;
    s.guestsSpawned = 0;
    const units = Object.values(delivered).reduce((sum, amount) => sum + amount, 0);
    return result(true, `${s.day}日目の朝です。${units ? '発注した商品が届きました。' : '在庫を確認して営業をはじめましょう。'}`, { delivered });
  }

  getSummary() {
    const s = this.state;
    const t = s.totals;
    return {
      day: s.day,
      revenue: t.revenue,
      tips: t.tips,
      sales: t.revenue + t.tips,
      ingredientCost: t.ingredientCost,
      expenses: t.expenses,
      operatingProfit: t.revenue + t.tips - t.ingredientCost - t.expenses,
      cash: s.cash,
      startCash: t.startCash,
      cashChange: s.cash - t.startCash,
      debt: s.debt,
      procurement: t.procurement,
      purchaseBudget: s.purchaseBudget,
      purchaseSpent: s.purchaseSpent,
      served: t.served,
      paid: t.paid,
      lost: t.lost,
      waste: t.waste,
      cleaned: t.cleaned,
      rating: t.ratingCount ? t.ratingTotal / t.ratingCount : 0,
      reputation: s.reputation,
      inventory: clone(s.inventory),
      pendingDelivery: clone(s.pendingDelivery),
    };
  }

  _refreshHistory() {
    const s = this.state;
    if (s.phase === 'closed' && s.history.at(-1)?.day === s.day) s.history[s.history.length - 1] = this.getSummary();
  }
}
