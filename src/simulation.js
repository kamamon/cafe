/** Deterministic v3 café operations and yen-based, tax-inclusive management accounts.
 * Customer demand coefficients are scenarios, not measured population averages.
 * Inventory purchases, consumed stock, accrued expenses and cash payments are separate.
 */
import {
  INGREDIENTS, MENU, SHOP_SIZES, STAFF_ROLES, LOCATIONS, PROPERTY_TYPES,
  EQUIPMENT_CATALOG, DEFAULT_OPENING_PLAN, DEFAULT_OWNER_DRAW, INITIAL_STOCK,
  SAVE_VERSION, OPEN_MINUTE, CLOSE_MINUTE, MINUTES_PER_SECOND, LOAN_INTEREST_RATE,
  INITIAL_OPERATING_MODEL, calculateMenuEconomics, calculateDemand, quoteOpening,
} from './economy-data.js';
export * from './economy-data.js';

const MENUS = new Map(MENU.map(m => [m.id, m]));
const NAMES = ['アオイ', 'ハル', 'ミナ', 'ソウタ', 'ナギ', 'ユイ', 'レイ', 'ヒナ', 'コウ', 'サキ', 'リツ', 'カエデ'];
const START_DATE = INITIAL_OPERATING_MODEL.date;
const DAY_MS = 86400000;
const CATEGORIES = ['coffee', 'kitchen', 'refrigeration', 'washing'];
const ROLES = ['hall', 'kitchen'];
const EXPENSE_KEYS = ['rent', 'utilities', 'other', 'wages', 'hiringFees', 'advertising', 'shipping', 'research'];
const COUNTERS = ['revenue', 'tips', 'ingredientCost', 'practiceCost', 'wasteCost', 'expenses', 'expensesPaid', 'procurement', 'stockReceived', 'prepaidRentUsed', 'served', 'paid', 'lost', 'waste', 'cleaned', 'ratingTotal', 'ratingCount', 'debtPaid', 'rent', 'utilities', 'other', 'wages', 'hiringFees', 'advertising', 'shipping', 'research', 'capitalSpending', 'depositAdded', 'loanPrincipalPaid', 'loanInterestPaid', 'interestAccrued', 'loanPrincipalDue', 'loanArrearsPaid', 'ownerDraw', 'ownerDrawShortfall', 'arrivals', 'admitted', 'groups', 'servedGroups', 'paidGroups', 'lostFull', 'lostPrice', 'lostStock', 'lostWait', 'regularOrders', 'emergencyOrders', 'openDays', 'days'];
const clone = value => JSON.parse(JSON.stringify(value));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
const validNumber = (v, min = 0, max = 1e12) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const validInteger = (v, min = 0, max = 1e12) => validNumber(v, min, max) && Number.isSafeInteger(v);
const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const zeroStock = () => Object.fromEntries(Object.keys(INGREDIENTS).map(id => [id, 0]));
const counters = () => Object.fromEntries(COUNTERS.map(k => [k, 0]));
const result = (ok, message, data = {}) => ({ ok, message, ...data });
const yen = n => Math.round(n).toLocaleString('ja-JP');
const dateValue = str => Date.parse(`${str}T00:00:00Z`);
const addDays = (str, n) => new Date(dateValue(str) + n * DAY_MS).toISOString().slice(0, 10);
const monthKey = date => date.slice(0, 7);
const dayOfMonth = date => Number(date.slice(8));
const daysInMonth = date => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();
const isMonthEnd = date => dayOfMonth(date) === daysInMonth(date);
const monthEnd = date => `${monthKey(date)}-${String(daysInMonth(date)).padStart(2, '0')}`;
const dailyAccrual = (amount, date) => Math.floor(amount * dayOfMonth(date) / daysInMonth(date)) - Math.floor(amount * (dayOfMonth(date) - 1) / daysInMonth(date));
const stockValue = lots => lots.reduce((sum, lot) => sum + lot.quantity * lot.unitCost, 0);
const validDate = str => typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str) && Number.isFinite(dateValue(str)) && new Date(dateValue(str)).toISOString().slice(0, 10) === str;

function dayTotals(s) {
  return { ...counters(), startCash: s.cash, startDebt: s.debt, startLoanBalance: s.loan.balance,
    startLoanInterestDue: s.loan.interestDue, startLoanPrincipalArrears: s.loan.principalArrears };
}
function initialState(input) {
  const q = quoteOpening(input);
  const s = {
    day: 1, date: START_DATE, phase: 'prep', minute: OPEN_MINUTE, elapsed: 0,
    cash: q.workingCash, debt: 0, openingPlan: clone(q.plan), openingCash: q.workingCash,
    shop: { sizeId: q.plan.sizeId, openingSizeId: q.plan.sizeId, shiftSizeId: null,
      locationId: q.plan.locationId, propertyType: q.plan.propertyType, equipment: clone(q.plan.equipment), totalExpansionCost: 0, totalUpgradeCost: 0 },
    assets: { equipment: q.equipmentCost, fitout: q.fitoutCost, furniture: q.furnitureCost,
      deposit: q.deposit, prepaidRent: q.prepaidRent, prepaidProcurement: 0 },
    payables: Object.fromEntries(EXPENSE_KEYS.map(k => [k, 0])),
    loan: { originalPrincipal: q.loanPrincipal, balance: q.loanPrincipal, annualRate: q.annualRate,
      months: q.loanMonths, monthlyPayment: q.monthlyPayment, scheduledMonths: 0,
      interestDue: 0, principalArrears: 0, interestCarry: 0,
      totalPrincipalPaid: 0, totalInterestPaid: 0, totalInterestAccrued: 0, lastPaymentDate: null },
    staff: { hired: { hall: 0, kitchen: 0 }, shift: { hall: 0, kitchen: 0 },
      hours: { hall: 4, kitchen: 4 }, shiftHours: { hall: 4, kitchen: 4 }, timer: 0,
      timers: { hall: 0, kitchen: 0 }, lastAction: null, lastActions: { hall: [], kitchen: [] } },
    ownerDraw: DEFAULT_OWNER_DRAW, reputation: INITIAL_OPERATING_MODEL.reputation,
    menu: Object.fromEntries(MENU.map(m => [m.id, { price: m.basePrice, enabled: m.initiallyUnlocked,
      unlocked: m.initiallyUnlocked, development: m.initiallyUnlocked ? 100 : 0, recipeLevel: m.initiallyUnlocked ? INITIAL_OPERATING_MODEL.recipeLevel : 25, salesCount: 0 }])),
    skills: { coffee: INITIAL_OPERATING_MODEL.skill, kitchen: INITIAL_OPERATING_MODEL.skill, service: INITIAL_OPERATING_MODEL.skill }, afterHoursMinutes: 120,
    marketing: { awareness: INITIAL_OPERATING_MODEL.awareness, followers: 35, dailyBudget: 0, monthSpent: 0, posts: 0,
      lastPostDay: 0, postsToday: 0, reach: 0, inquiries: 0, attributedVisits: 0, todayBoost: 0 },
    weather: { id: 'clear', name: '晴れ', factor: 1 },
    inventory: zeroStock(), stockLots: [], deliveries: [], nextLotId: 1, nextDeliveryId: 1,
    regularOrderMonths: [], purchaseBudget: 200000, purchaseSpent: 0,
    pendingDelivery: zeroStock(), lastDelivery: zeroStock(),
    customers: [], jobs: { coffee: null, kitchen: null }, hand: null, dirtyTables: [], cleaningReadyAt: 0,
    arrivalSchedule: [], nextArrival: 0, nextCustomerId: 1, guestsSpawned: 0,
    groupsSpawned: 0, lifetimeServed: 0, lifetimeRevenue: 0, seed: 246813579,
    lifetime: counters(), months: {}, history: [], totals: null, restToday: false,
  };
  for (const [id, quantity] of Object.entries(q.openingStock || INITIAL_STOCK)) {
    if (!quantity) continue;
    s.stockLots.push({ id: s.nextLotId++, ingredientId: id, quantity, unitCost: INGREDIENTS[id].cost,
      receivedDate: START_DATE, expiresDate: addDays(START_DATE, INGREDIENTS[id].shelfLifeDays), source: 'opening' });
    s.inventory[id] += quantity;
  }
  s.totals = dayTotals(s);
  s.months[monthKey(START_DATE)] = { ...counters(), month: monthKey(START_DATE), startCash: s.cash, closingCash: s.cash, settled: false };
  return s;
}

/** A v3 save is a complete accounting state. No old save is silently re-financed. */
function validateState(s) {
  const fail = () => { throw new Error('セーブデータの形式または会計の整合性が正しくありません。'); };
  if (!isRecord(s) || !['prep', 'open', 'closing', 'closed'].includes(s.phase)) fail();
  if (!validInteger(s.day, 1, 36525) || !validDate(s.date) || s.date !== addDays(START_DATE, s.day - 1)) fail();
  if (!validInteger(s.cash) || !validInteger(s.debt) || !validInteger(s.openingCash) || !validNumber(s.minute, OPEN_MINUTE, CLOSE_MINUTE) || !validNumber(s.elapsed, 0, 10000)) fail();
  let q; try { q = quoteOpening(s.openingPlan); } catch { fail(); }
  if (s.openingCash !== q.workingCash || !isRecord(s.shop) || !has(SHOP_SIZES, s.shop.sizeId) || !has(LOCATIONS, s.shop.locationId) || !has(PROPERTY_TYPES, s.shop.propertyType)) fail();
  if (s.shop.openingSizeId !== q.plan.sizeId || s.shop.locationId !== q.plan.locationId || s.shop.propertyType !== q.plan.propertyType || SHOP_SIZES[s.shop.sizeId].seats < SHOP_SIZES[q.plan.sizeId].seats) fail();
  if (!isRecord(s.shop.equipment) || CATEGORIES.some(k => !has(EQUIPMENT_CATALOG[k], s.shop.equipment[k]))) fail();
  if (s.shop.shiftSizeId !== null && !has(SHOP_SIZES, s.shop.shiftSizeId)) fail();
  for (const value of [s.lifetime, s.totals]) {
    if (!isRecord(value)) fail();
    for (const k of COUNTERS) if (!(k === 'ratingTotal' ? validNumber(value[k]) : validInteger(value[k]))) fail();
    if (value.tips !== 0 || value.paid > value.served || value.ratingCount !== value.paid || value.expenses !== EXPENSE_KEYS.reduce((sum, key) => sum + value[key], 0)) fail();
  }
  const l = s.lifetime, t = s.totals;
  const cashOut = c => c.expensesPaid + c.procurement + c.capitalSpending + c.depositAdded + c.loanPrincipalPaid + c.loanInterestPaid + c.ownerDraw;
  if (s.cash !== q.workingCash + l.revenue - cashOut(l) || s.cash !== t.startCash + t.revenue - cashOut(t)) fail();
  if (!isRecord(s.assets) || ['equipment', 'fitout', 'furniture', 'deposit', 'prepaidRent', 'prepaidProcurement'].some(k => !validInteger(s.assets[k]))) fail();
  if (s.assets.deposit !== q.deposit + l.depositAdded || s.assets.prepaidRent !== q.prepaidRent - l.prepaidRentUsed || s.assets.prepaidProcurement !== l.procurement - l.stockReceived) fail();
  if (s.assets.equipment + s.assets.fitout + s.assets.furniture !== q.equipmentCost + q.fitoutCost + q.furnitureCost + l.capitalSpending) fail();
  if (!isRecord(s.payables) || EXPENSE_KEYS.some(k => !validInteger(s.payables[k])) || s.debt !== Object.values(s.payables).reduce((a, b) => a + b, 0) || s.debt !== l.expenses - l.expensesPaid - l.prepaidRentUsed) fail();
  const loan = s.loan;
  if (!isRecord(loan)) fail();
  for (const k of ['originalPrincipal', 'balance', 'months', 'monthlyPayment', 'scheduledMonths', 'interestDue', 'principalArrears', 'totalPrincipalPaid', 'totalInterestPaid', 'totalInterestAccrued']) if (!validInteger(loan[k])) fail();
  if (loan.originalPrincipal !== q.loanPrincipal || loan.annualRate !== q.annualRate || loan.months !== q.loanMonths || loan.monthlyPayment !== q.monthlyPayment || !validNumber(loan.interestCarry, 0, 1)) fail();
  if (loan.balance !== loan.originalPrincipal - l.loanPrincipalPaid || loan.interestDue !== l.interestAccrued - l.loanInterestPaid || loan.principalArrears !== l.loanPrincipalDue - l.loanArrearsPaid || loan.principalArrears > loan.balance) fail();
  if (loan.totalPrincipalPaid !== l.loanPrincipalPaid || loan.totalInterestPaid !== l.loanInterestPaid || loan.totalInterestAccrued !== l.interestAccrued) fail();
  for (const key of ['inventory', 'pendingDelivery', 'lastDelivery']) {
    if (!isRecord(s[key]) || Object.keys(s[key]).length !== Object.keys(INGREDIENTS).length || Object.keys(INGREDIENTS).some(id => !validInteger(s[key][id]))) fail();
  }
  if (!Array.isArray(s.stockLots) || s.stockLots.length > 20000 || !Array.isArray(s.deliveries) || s.deliveries.length > 20000) fail();
  const inventory = zeroStock(), pending = zeroStock(); const lotIds = new Set(), deliveryIds = new Set();
  for (const lot of s.stockLots) {
    if (!isRecord(lot) || !validInteger(lot.id, 1, s.nextLotId - 1) || lotIds.has(lot.id) || !has(INGREDIENTS, lot.ingredientId) || !validInteger(lot.quantity, 1) || !validInteger(lot.unitCost, 1) || !validDate(lot.receivedDate) || !validDate(lot.expiresDate) || lot.receivedDate > s.date || lot.expiresDate <= s.date) fail();
    inventory[lot.ingredientId] += lot.quantity; lotIds.add(lot.id);
  }
  for (const d of s.deliveries) {
    if (!isRecord(d) || !validInteger(d.id, 1, s.nextDeliveryId - 1) || deliveryIds.has(d.id) || !has(INGREDIENTS, d.ingredientId) || !validInteger(d.quantity, 1) || !validInteger(d.unitCost, 1) || !validDate(d.date) || d.date < s.date || !validNumber(d.minute, OPEN_MINUTE, CLOSE_MINUTE) || !['regular', 'emergency'].includes(d.mode)) fail();
    pending[d.ingredientId] += d.quantity; deliveryIds.add(d.id);
  }
  if (Object.keys(INGREDIENTS).some(id => inventory[id] !== s.inventory[id] || pending[id] !== s.pendingDelivery[id])) fail();
  if (stockValue(s.stockLots) !== q.openingStockCost + l.stockReceived - l.ingredientCost || stockValue(s.deliveries) !== s.assets.prepaidProcurement) fail();
  if (!validInteger(s.purchaseBudget) || !validInteger(s.purchaseSpent, 0, s.purchaseBudget) || !Array.isArray(s.regularOrderMonths) || new Set(s.regularOrderMonths).size !== s.regularOrderMonths.length || s.regularOrderMonths.some(m => !/^\d{4}-\d{2}$/.test(m) || m > monthKey(s.date))) fail();
  if (!isRecord(s.months) || !isRecord(s.months[monthKey(s.date)]) || Object.keys(s.months).length > 1201) fail();
  const sums = counters();
  for (const [key, m] of Object.entries(s.months)) {
    if (!/^\d{4}-\d{2}$/.test(key) || key !== m.month || !validInteger(m.startCash) || !validInteger(m.closingCash) || typeof m.settled !== 'boolean') fail();
    for (const k of COUNTERS) { if (!(k === 'ratingTotal' ? validNumber(m[k]) : validInteger(m[k]))) fail(); sums[k] += m[k]; }
    if (m.closingCash !== m.startCash + m.revenue - cashOut(m)) fail();
  }
  if (COUNTERS.some(k => Math.abs(l[k] - sums[k]) > 1e-6) || s.purchaseSpent !== s.months[monthKey(s.date)].procurement + s.months[monthKey(s.date)].shipping) fail();
  const staff = s.staff;
  if (!isRecord(staff) || !isRecord(staff.hired) || !isRecord(staff.shift) || !isRecord(staff.hours) || !isRecord(staff.shiftHours) || !isRecord(staff.timers) || !isRecord(staff.lastActions)) fail();
  for (const role of ROLES) if (!validInteger(staff.hired[role], 0, 2) || !validInteger(staff.shift[role], 0, 2) || ![4, 6, 8].includes(staff.hours[role]) || ![4, 6, 8].includes(staff.shiftHours[role]) || !validNumber(staff.timers[role], 0, 100) || !Array.isArray(staff.lastActions[role]) || staff.lastActions[role].length > 6) fail();
  if (ROLES.reduce((a, r) => a + staff.hired[r], 0) > SHOP_SIZES[s.shop.sizeId].maxStaff || (['open', 'closing'].includes(s.phase) && ROLES.some(r => staff.hired[r] !== staff.shift[r] || staff.hours[r] !== staff.shiftHours[r]))) fail();
  if (!validNumber(s.reputation, 0, 5) || !isRecord(s.skills) || ['coffee', 'kitchen', 'service'].some(k => !validNumber(s.skills[k], 0, 100)) || !validInteger(s.afterHoursMinutes, 0, 120) || !validInteger(s.ownerDraw, 0, 1000000)) fail();
  if (!isRecord(s.menu) || Object.keys(s.menu).length !== MENU.length) fail();
  for (const m of MENU) {
    const state = s.menu[m.id];
    if (!isRecord(state) || !validInteger(state.price, 100, 5000) || typeof state.enabled !== 'boolean' || typeof state.unlocked !== 'boolean' || (state.enabled && !state.unlocked) || !validNumber(state.development, 0, 100) || state.unlocked !== (state.development === 100) || !validNumber(state.recipeLevel, 0, 100) || !validInteger(state.salesCount)) fail();
  }
  const marketing = s.marketing;
  if (!isRecord(marketing) || !validNumber(marketing.awareness, 0, 1) || !validInteger(marketing.dailyBudget, 0, 20000) || !validInteger(marketing.monthSpent, 0, 300000) || marketing.monthSpent !== s.months[monthKey(s.date)].advertising || !validNumber(marketing.todayBoost, 0, 1)) fail();
  for (const k of ['followers', 'posts', 'lastPostDay', 'postsToday', 'reach', 'inquiries', 'attributedVisits']) if (!validInteger(marketing[k])) fail();
  if (!isRecord(s.weather) || !['clear', 'cloud', 'rain'].includes(s.weather.id) || !validNumber(s.weather.factor, 0.5, 1.2)) fail();
  if (!validInteger(s.nextCustomerId, 1) || !validInteger(s.nextLotId, 1) || !validInteger(s.nextDeliveryId, 1) || !validInteger(s.seed, 0, 0xffffffff) || !validInteger(s.guestsSpawned) || !validInteger(s.groupsSpawned)) fail();
  if (!validNumber(s.nextArrival, 0, 900) || !validNumber(s.cleaningReadyAt, 0, s.elapsed + 100) || typeof s.restToday !== 'boolean') fail();
  if (s.lifetimeServed !== l.paid || s.lifetimeRevenue !== l.revenue) fail();
  if (!Array.isArray(s.arrivalSchedule) || s.arrivalSchedule.length > 1000 || s.arrivalSchedule.some(a => !isRecord(a) || !validNumber(a.at, 0, 900) || !validInteger(a.quantity, 1, 4))) fail();
  const tableIds = SHOP_SIZES[s.shop.sizeId].tableIds;
  const validAction = action => isRecord(action) && ['order', 'checkout', 'clean', 'cook', 'serve'].includes(action.kind)
    && (action.tableId === null || tableIds.includes(action.tableId)) && [null, 'coffee', 'kitchen'].includes(action.station)
    && validNumber(action.at, 0, s.elapsed) && validInteger(action.staffIndex, 0, 1);
  if (staff.lastAction !== null && !validAction(staff.lastAction)) fail();
  if (ROLES.some(role => staff.lastActions[role].some(action => !validAction(action)))) fail();
  if (!Array.isArray(s.dirtyTables) || new Set(s.dirtyTables).size !== s.dirtyTables.length || s.dirtyTables.some(id => !tableIds.includes(id))) fail();
  if (!Array.isArray(s.customers) || s.customers.length > 24) fail();
  const ids = new Set(), occupied = new Set();
  for (const c of s.customers) {
    if (!isRecord(c) || !/^c[1-9]\d*$/.test(c.id) || ids.has(c.id) || !validInteger(Number(c.id.slice(1)), 1, s.nextCustomerId - 1) || !tableIds.includes(c.table) || !MENUS.has(c.menuId) || !['arriving', 'waiting', 'ordered', 'eating', 'paying', 'leaving'].includes(c.status)) fail();
    if (!validInteger(c.quantity, 1, 4) || c.partySize !== c.quantity || !validInteger(c.unitPrice, 100, 5000) || c.amount !== c.unitPrice * c.quantity || typeof c.name !== 'string' || c.name.length > 40 || /[<>]/.test(c.name)) fail();
    for (const k of ['waitRemaining', 'waitTotal', 'arrivalRemaining', 'eatRemaining', 'leaveRemaining', 'timeWaited']) if (!validNumber(c[k], 0, 10000)) fail();
    if (!validNumber(c.rating, 0, 5) || !validNumber(c.quality, 0, 100) || !validInteger(c.style, 0, 5)) fail();
    if (c.status !== 'leaving') { if (occupied.has(c.table) || s.dirtyTables.includes(c.table)) fail(); occupied.add(c.table); }
    ids.add(c.id);
  }
  const validDish = d => isRecord(d) && MENUS.has(d.menuId) && validInteger(d.quantity, 1, 4) && validInteger(d.cost) && validNumber(d.quality, 0, 100) && (d.customerId === null || /^c[1-9]\d*$/.test(d.customerId));
  if (!isRecord(s.jobs) || Object.keys(s.jobs).length !== 2) fail();
  for (const station of ['coffee', 'kitchen']) {
    const j = s.jobs[station];
    if (j !== null && (!validDish(j) || MENUS.get(j.menuId).station !== station || !validNumber(j.total, 0.5, 100) || !validNumber(j.remaining, 0, j.total) || typeof j.ready !== 'boolean' || j.ready !== (j.remaining === 0))) fail();
  }
  if (s.hand !== null && !validDish(s.hand)) fail();
  if (['prep', 'closed'].includes(s.phase) && (s.customers.length || s.hand || s.jobs.coffee || s.jobs.kitchen)) fail();
  if (!Array.isArray(s.history) || s.history.length > 90) fail();
  for (const h of s.history) {
    if (!isRecord(h) || !validInteger(h.day, 1, s.day) || h.date !== addDays(START_DATE, h.day - 1) || !validInteger(h.cash) || h.operatingProfit !== h.revenue - h.ingredientCost - h.expenses || h.netProfit !== h.operatingProfit - h.interestAccrued || h.cashChange !== h.cash - h.startCash) fail();
  }
  return s;
}

export class CafeSimulation {
  constructor(saved = null, openingPlan = DEFAULT_OPENING_PLAN) {
    if (saved === null || saved === undefined || saved === '') { this.state = initialState(openingPlan); return; }
    let envelope;
    try { envelope = typeof saved === 'string' ? JSON.parse(saved) : clone(saved); }
    catch { throw new Error('セーブデータを読み込めませんでした。'); }
    if (!isRecord(envelope) || envelope.version !== SAVE_VERSION) throw new Error('この経営モデルはv3専用です。旧データは元の形式で保管してください。');
    this.state = validateState(envelope.state);
  }
  serialize() { return JSON.stringify({ version: SAVE_VERSION, state: this.state }); }
  _random() { this.state.seed = (Math.imul(this.state.seed, 1664525) + 1013904223) >>> 0; return this.state.seed / 4294967296; }
  _canManage() { return ['prep', 'closed'].includes(this.state.phase); }
  _month() { return this.state.months[monthKey(this.state.date)]; }
  _add(key, amount) { if (!amount) return; this.state.totals[key] += amount; this._month()[key] += amount; this.state.lifetime[key] += amount; }
  _refresh() {
    const s = this.state, month = this._month(); month.closingCash = s.cash;
    month.loanBalance = s.loan.balance; month.payables = s.debt; month.inventoryValue = stockValue(s.stockLots);
    if (s.phase === 'closed' && s.history.at(-1)?.day === s.day) s.history[s.history.length - 1] = this.getSummary();
  }
  _expense(key, amount, paid = false) {
    if (!amount) return;
    this._add(key, amount); this._add('expenses', amount);
    if (paid) { this.state.cash -= amount; this._add('expensesPaid', amount); }
    else { this.state.payables[key] += amount; this.state.debt += amount; }
  }
  _fixedMonthly(sizeId = this.state.shop.sizeId) {
    const s = this.state, shop = SHOP_SIZES[sizeId];
    return { rent: shop.areaTsubo * LOCATIONS[s.shop.locationId].rentPerTsubo,
      utilities: shop.monthlyUtilities,
      other: shop.monthlyOther + CATEGORIES.reduce((n, k) => n + EQUIPMENT_CATALOG[k][s.shop.equipment[k]].maintenanceMonthly, 0) };
  }
  _dailyWages(roster = this.state.staff.hired, hours = this.state.staff.hours) {
    return ROLES.reduce((sum, role) => sum + Math.round(roster[role] * hours[role] * LOCATIONS[this.state.shop.locationId].hourlyWage[role] * (1 + STAFF_ROLES[role].burdenRate)), 0);
  }
  getFinanceOverview() {
    const s = this.state, shop = SHOP_SIZES[s.shop.sizeId], fixed = this._fixedMonthly(), active = ['open', 'closing'].includes(s.phase);
    const dailyWages = this._dailyWages(active ? s.staff.shift : s.staff.hired, active ? s.staff.shiftHours : s.staff.hours);
    const monthlyFixed = fixed.rent + fixed.utilities + fixed.other;
    const dailyExpense = dailyAccrual(monthlyFixed, s.date), estimatedInterest = Math.round(s.loan.balance * s.loan.annualRate / 365);
    const monthlyPayment = s.loan.balance ? s.loan.monthlyPayment : s.loan.interestDue;
    const enabled = MENU.filter(m => s.menu[m.id].enabled).map(m => this.getMenuDetails(m.id));
    const contribution = enabled.length ? enabled.reduce((n, m) => n + m.margin, 0) / enabled.length : 1;
    return { sizeId: s.shop.sizeId, shop, location: LOCATIONS[s.shop.locationId], tableCount: shop.tableIds.length, seats: shop.seats,
      staffCount: ROLES.reduce((n, r) => n + s.staff.hired[r], 0), maxStaff: shop.maxStaff,
      dailyExpense, dailyWages, dailyPrincipal: Math.max(0, Math.round(monthlyPayment / daysInMonth(s.date)) - estimatedInterest), estimatedInterest,
      estimatedDailyPayment: Math.round(monthlyPayment / daysInMonth(s.date)), estimatedDailyOutflow: dailyExpense + dailyWages + Math.round(monthlyPayment / daysInMonth(s.date)),
      monthlyRent: fixed.rent, monthlyUtilities: fixed.utilities, monthlyOther: fixed.other,
      monthlyWages: dailyWages * 26, monthlyFixed, monthlyPayment, annualRate: s.loan.annualRate, interestRate: s.loan.annualRate,
      loanBalance: s.loan.balance, loanInterestDue: s.loan.interestDue, loanPrincipalArrears: s.loan.principalArrears,
      loanTotalDue: s.loan.balance + s.loan.interestDue, totalPrincipalPaid: s.loan.totalPrincipalPaid, totalInterestPaid: s.loan.totalInterestPaid,
      cash: s.cash, debt: s.debt, payables: s.debt, payableBreakdown: clone(s.payables), inventoryValue: stockValue(s.stockLots),
      prepaidProcurement: s.assets.prepaidProcurement, prepaidRent: s.assets.prepaidRent, deposit: s.assets.deposit,
      equipmentValue: s.assets.equipment, fixedAssets: s.assets.equipment + s.assets.fitout + s.assets.furniture,
      ownCapital: s.openingPlan.ownCapital, ownerDraw: s.ownerDraw, canManage: this._canManage(),
      breakEvenCustomers: Math.ceil((monthlyFixed + dailyWages * 26 + monthlyPayment + s.ownerDraw + s.marketing.dailyBudget * 26) / Math.max(1, contribution) / 26),
      nextPaymentDate: monthEnd(s.date), remainingMonths: Math.max(0, s.loan.months - s.loan.scheduledMonths) };
  }
  getSummary() {
    const s = this.state, t = s.totals;
    const operatingProfit = t.revenue - t.ingredientCost - t.expenses;
    return { ...clone(t), day: s.day, date: s.date, sales: t.revenue, operatingProfit,
      netProfit: operatingProfit - t.interestAccrued, loanPaid: t.loanPrincipalPaid + t.loanInterestPaid,
      loanBalance: s.loan.balance, loanInterestDue: s.loan.interestDue, loanPrincipalArrears: s.loan.principalArrears,
      sizeId: s.shop.sizeId, cash: s.cash, cashChange: s.cash - t.startCash, debt: s.debt, payables: s.debt,
      purchaseBudget: s.purchaseBudget, purchaseSpent: s.purchaseSpent,
      rating: t.ratingCount ? t.ratingTotal / t.ratingCount : s.reputation, reputation: s.reputation,
      inventory: clone(s.inventory), inventoryValue: stockValue(s.stockLots), pendingDelivery: clone(s.pendingDelivery),
      prepaidProcurement: s.assets.prepaidProcurement, prepaidRent: s.assets.prepaidRent, restDay: s.restToday };
  }
  getMonthlyReport(month = monthKey(this.state.date)) {
    const s = this.state, m = s.months[month];
    if (!m) return null;
    const cashOut = m.expensesPaid + m.procurement + m.capitalSpending + m.depositAdded + m.loanPrincipalPaid + m.loanInterestPaid + m.ownerDraw;
    return { ...clone(m), operatingProfit: m.revenue - m.ingredientCost - m.expenses,
      netProfit: m.revenue - m.ingredientCost - m.expenses - m.interestAccrued,
      cashIn: m.revenue, cashOut, cashChange: m.closingCash - m.startCash,
      loanBalance: m.loanBalance ?? s.loan.balance, payables: m.payables ?? s.debt,
      inventoryValue: m.inventoryValue ?? stockValue(s.stockLots), months: Object.keys(s.months).sort().reverse() };
  }
  setOwnerDraw(amount) {
    if (!this._canManage()) return result(false, '生活費は営業終了後か準備中に設定できます。');
    if (!validInteger(amount, 0, 1000000)) return result(false, '生活費を0〜1,000,000円で設定してください。');
    this.state.ownerDraw = amount; this._refresh(); return result(true, `毎月の生活費引出しを${yen(amount)}円に設定しました。`);
  }
  _accrueDay() {
    const s = this.state, fixed = this._fixedMonthly(s.shop.shiftSizeId || s.shop.sizeId);
    const rent = dailyAccrual(fixed.rent, s.date), prepaid = Math.min(rent, s.assets.prepaidRent);
    this._expense('rent', rent);
    if (prepaid) { s.assets.prepaidRent -= prepaid; s.payables.rent -= prepaid; s.debt -= prepaid; this._add('prepaidRentUsed', prepaid); }
    this._expense('utilities', dailyAccrual(fixed.utilities, s.date));
    this._expense('other', dailyAccrual(fixed.other, s.date));
    if (!s.restToday) this._expense('wages', this._dailyWages(s.staff.shift, s.staff.shiftHours));
    const year = Number(s.date.slice(0, 4));
    const yearDays = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / DAY_MS;
    const raw = s.loan.balance * s.loan.annualRate / yearDays + s.loan.interestCarry;
    const interest = Math.floor(raw + 1e-9); s.loan.interestCarry = Math.max(0, raw - interest);
    s.loan.interestDue += interest; s.loan.totalInterestAccrued += interest; this._add('interestAccrued', interest);
    if (isMonthEnd(s.date)) this._settleMonth();
  }
  _applyLoanPayment(amount) {
    const s = this.state, interest = Math.min(amount, s.loan.interestDue), principal = Math.min(amount - interest, s.loan.balance);
    const arrears = Math.min(principal, s.loan.principalArrears);
    s.cash -= interest + principal; s.loan.interestDue -= interest; s.loan.balance -= principal; s.loan.principalArrears -= arrears;
    s.loan.totalInterestPaid += interest; s.loan.totalPrincipalPaid += principal;
    this._add('loanInterestPaid', interest); this._add('loanPrincipalPaid', principal); this._add('loanArrearsPaid', arrears);
    if (interest + principal) s.loan.lastPaymentDate = s.date;
    if (!s.loan.balance) s.loan.interestCarry = 0;
    return { amount: interest + principal, interest, principal };
  }
  _settleMonth() {
    const s = this.state, month = this._month();
    if (month.settled) return;
    for (const key of EXPENSE_KEYS) {
      const paid = Math.min(s.cash, s.payables[key]); s.cash -= paid; s.payables[key] -= paid; s.debt -= paid;
      this._add('expensesPaid', paid); this._add('debtPaid', paid);
    }
    s.loan.scheduledMonths++;
    const finalMonth = s.loan.scheduledMonths >= s.loan.months;
    const scheduled = Math.min(s.loan.balance - s.loan.principalArrears,
      finalMonth ? s.loan.balance : Math.max(0, s.loan.monthlyPayment - month.interestAccrued));
    s.loan.principalArrears += scheduled; this._add('loanPrincipalDue', scheduled);
    this._applyLoanPayment(Math.min(s.cash, s.loan.interestDue + s.loan.principalArrears));
    const draw = Math.min(s.cash, s.ownerDraw); s.cash -= draw; this._add('ownerDraw', draw); this._add('ownerDrawShortfall', s.ownerDraw - draw);
    month.settled = true; month.loanBalance = s.loan.balance; month.payables = s.debt; month.inventoryValue = stockValue(s.stockLots);
  }
  repayLoan(amount) {
    if (!this._canManage()) return result(false, '返済は営業終了後か準備中に行えます。');
    if (!validInteger(amount, 1) || amount > this.state.cash || amount > this.state.loan.balance + this.state.loan.interestDue) return result(false, '残金とローン残額の範囲内で返済額を指定してください。');
    const payment = this._applyLoanPayment(amount); this._refresh();
    return result(true, `${yen(payment.amount)}円を返済しました。`, payment);
  }
  hireStaff(role, hours = null) {
    const s = this.state;
    if (!this._canManage()) return result(false, '雇用は準備中か閉店後に変更できます。');
    if (!has(STAFF_ROLES, role)) return result(false, '担当を選んでください。');
    if (hours !== null && ![4, 6, 8].includes(hours)) return result(false, '勤務時間は4・6・8時間です。');
    if (s.staff.hired[role] >= 2 || ROLES.reduce((n, r) => n + s.staff.hired[r], 0) >= SHOP_SIZES[s.shop.sizeId].maxStaff) return result(false, 'この規模の採用上限に達しています。');
    const fee = STAFF_ROLES[role].hiringFee;
    if (s.cash < fee) return result(false, '採用・教育費の残金が足りません。');
    this._expense('hiringFees', fee, true); s.staff.hired[role]++;
    if (hours !== null) s.staff.hours[role] = hours;
    this._refresh(); return result(true, `${STAFF_ROLES[role].name}を1名採用しました。採用費${yen(fee)}円。`);
  }
  dismissStaff(role) {
    if (!this._canManage()) return result(false, '雇用は準備中か閉店後に変更できます。');
    if (!has(STAFF_ROLES, role) || !this.state.staff.hired[role]) return result(false, 'この担当のスタッフはいません。');
    this.state.staff.hired[role]--; this._refresh(); return result(true, `${STAFF_ROLES[role].name}の次回以降の勤務を1名減らしました。`);
  }
  setStaffHours(role, hours) {
    if (!this._canManage()) return result(false, '勤務時間は開店前に確定します。');
    if (!has(STAFF_ROLES, role) || ![4, 6, 8].includes(hours)) return result(false, '担当と4・6・8時間の勤務を選んでください。');
    this.state.staff.hours[role] = hours; this._refresh(); return result(true, `${STAFF_ROLES[role].name}を開店から${hours}時間勤務に設定しました。`);
  }
  getExpansionQuote(sizeId) {
    const s = this.state;
    if (!has(SHOP_SIZES, sizeId) || SHOP_SIZES[sizeId].areaTsubo <= SHOP_SIZES[s.shop.sizeId].areaTsubo) return result(false, '現在より広い規模を選んでください。', { cost: 0 });
    const before = SHOP_SIZES[s.shop.sizeId], after = SHOP_SIZES[sizeId], place = LOCATIONS[s.shop.locationId];
    const fitout = (after.areaTsubo - before.areaTsubo) * PROPERTY_TYPES[s.shop.propertyType].fitoutPerTsubo;
    const furniture = after.furnitureCost - before.furnitureCost;
    const deposit = (after.areaTsubo - before.areaTsubo) * place.rentPerTsubo * place.depositMonths;
    const fixed = this._fixedMonthly(sizeId), cost = fitout + furniture + deposit;
    return result(true, '隣接区画を拡張するモデルです。追加借入はせず現金で支払います。', { cost, fitout, furniture, deposit,
      monthlyRent: fixed.rent, monthlyFixed: fixed.rent + fixed.utilities + fixed.other,
      items: [{ label: '増床部分の工事', amount: fitout }, { label: '追加家具', amount: furniture }, { label: '追加保証金', amount: deposit }] });
  }
  expandShop(sizeId) {
    if (!this._canManage()) return result(false, '拡張は準備中か閉店後に行えます。');
    const q = this.getExpansionQuote(sizeId); if (!q.ok) return q;
    const s = this.state;
    if (s.cash < q.cost) return result(false, '拡張費用の残金が足りません。');
    s.cash -= q.cost; s.assets.fitout += q.fitout; s.assets.furniture += q.furniture; s.assets.deposit += q.deposit;
    this._add('capitalSpending', q.fitout + q.furniture); this._add('depositAdded', q.deposit);
    s.shop.totalExpansionCost += q.cost; s.shop.sizeId = sizeId; this._refresh();
    return result(true, `${SHOP_SIZES[sizeId].name}へ拡張しました。商圏の需要は自動では増えません。`, { cost: q.cost });
  }
  getUpgradeQuote(category, rank) {
    if (!has(EQUIPMENT_CATALOG, category) || !has(EQUIPMENT_CATALOG[category], rank)) return result(false, '設備とランクを選んでください。', { cost: 0 });
    const ranks = ['basic', 'standard', 'premium'];
    if (ranks.indexOf(rank) <= ranks.indexOf(this.state.shop.equipment[category])) return result(false, '現在より上のランクを選んでください。', { cost: 0 });
    const equipment = EQUIPMENT_CATALOG[category][rank];
    return result(true, '新しい機器一式の購入額です。旧機器は予備資産として保有し、売却益は計上しません。', { cost: equipment.price, equipment, items: clone(equipment.items) });
  }
  upgradeEquipment(category, rank) {
    if (!this._canManage()) return result(false, '設備は準備中か閉店後に購入できます。');
    const q = this.getUpgradeQuote(category, rank); if (!q.ok) return q;
    if (this.state.cash < q.cost) return result(false, '設備購入の残金が足りません。');
    this.state.cash -= q.cost; this.state.assets.equipment += q.cost; this._add('capitalSpending', q.cost);
    this.state.shop.equipment[category] = rank; this.state.shop.totalUpgradeCost += q.cost; this._refresh();
    return result(true, `${q.equipment.name}を導入しました。`, { cost: q.cost });
  }
  _freshness(menu) {
    const date = this.state.date;
    const values = Object.keys(menu.recipe).map(id => {
      const lots = this.state.stockLots.filter(l => l.ingredientId === id).sort((a, b) => a.expiresDate.localeCompare(b.expiresDate));
      if (!lots.length) return 0.6;
      return clamp((dateValue(lots[0].expiresDate) - dateValue(date)) / DAY_MS / INGREDIENTS[id].shelfLifeDays, 0, 1);
    });
    return values.reduce((a, b) => a + b, 0) / values.length;
  }
  getMenuDetails(id) {
    const m = MENUS.get(id); if (!m) return null;
    const s = this.state, current = s.menu[id], equipment = EQUIPMENT_CATALOG[m.station][s.shop.equipment[m.station]];
    const economics = calculateMenuEconomics({ basePrice: m.basePrice, price: current.price, skill: s.skills[m.category],
      recipeLevel: current.recipeLevel, freshness: this._freshness(m), equipmentBonus: equipment.qualityBonus,
      priceTolerance: LOCATIONS[s.shop.locationId].priceTolerance });
    const { quality, fairPrice } = economics;
    const ingredientCost = Object.entries(m.recipe).reduce((sum, [key, quantity]) => {
      const lot = s.stockLots.filter(l => l.ingredientId === key).sort((a, b) => a.expiresDate.localeCompare(b.expiresDate))[0];
      return sum + quantity * (lot?.unitCost ?? INGREDIENTS[key].cost);
    }, 0);
    const acceptance = current.enabled && current.unlocked ? economics.acceptance : 0;
    return { ...m, ...clone(current), quality: Math.round(quality * 10) / 10, ingredientCost,
      margin: current.price - ingredientCost, marginRate: (current.price - ingredientCost) / current.price,
      fairPrice, acceptance, availableServings: this.availableServings(id), developmentCost: m.developmentCost,
      developmentMaterials: Object.fromEntries(Object.entries(m.recipe).map(([k, n]) => [k, n * 2])),
      canDevelop: s.phase === 'closed' && s.afterHoursMinutes >= 60 && current.recipeLevel < 100,
      note: '納得価格と注文率は、品質・立地・価格から計算するゲームモデルです。' };
  }
  setMenuPrice(id, price) {
    if (!this._canManage()) return result(false, '販売価格は準備中か閉店後に設定できます。');
    if (!MENUS.has(id) || !validInteger(price, 100, 5000)) return result(false, '価格を100〜5,000円の整数で設定してください。');
    this.state.menu[id].price = price; this._refresh(); return result(true, `${MENUS.get(id).name}を${yen(price)}円に設定しました。`);
  }
  setMenuEnabled(id, enabled) {
    if (!this._canManage()) return result(false, '販売メニューは準備中か閉店後に変更できます。');
    if (!MENUS.has(id) || typeof enabled !== 'boolean' || (enabled && !this.state.menu[id].unlocked)) return result(false, '未開発の商品は販売できません。');
    this.state.menu[id].enabled = enabled; this._refresh(); return result(true, `${MENUS.get(id).name}を${enabled ? '販売' : '休止'}にしました。`);
  }
  _gainSkill(category, amount) { this.state.skills[category] = clamp(this.state.skills[category] + amount * (1 - this.state.skills[category] / 105), 0, 100); }
  _recipeAvailable(recipe) { return Object.entries(recipe).every(([id, n]) => this.state.inventory[id] >= n); }
  _consume(recipe, kind = 'cooking') {
    const s = this.state; let cost = 0;
    for (const [id, quantity] of Object.entries(recipe)) {
      let need = quantity;
      const lots = s.stockLots.filter(l => l.ingredientId === id).sort((a, b) => a.expiresDate.localeCompare(b.expiresDate) || a.id - b.id);
      for (const lot of lots) { const take = Math.min(need, lot.quantity); lot.quantity -= take; need -= take; cost += take * lot.unitCost; if (!need) break; }
      s.inventory[id] -= quantity;
    }
    s.stockLots = s.stockLots.filter(l => l.quantity > 0); this._add('ingredientCost', cost);
    if (kind === 'practice') this._add('practiceCost', cost);
    if (kind === 'waste') this._add('wasteCost', cost);
    return cost;
  }
  practice(category) {
    const s = this.state;
    if (s.phase !== 'closed') return result(false, '練習は閉店後に行えます。');
    if (!['coffee', 'kitchen', 'service'].includes(category) || s.afterHoursMinutes < 30) return result(false, '練習には閉店後の持ち時間が30分必要です。');
    const recipe = category === 'coffee' ? { beans: 3, milk: 2 } : category === 'kitchen' ? { bread: 2, butter: 1, eggs: 1, greens: 1 } : {};
    if (!this._recipeAvailable(recipe)) return result(false, '練習用の材料が足りません。');
    if (s.skills[category] >= 100) return result(false, 'この技能は上限に達しています。');
    const before = s.skills[category], cost = this._consume(recipe, 'practice');
    s.afterHoursMinutes -= 30; this._gainSkill(category, 4); this._refresh();
    return result(true, `30分練習しました。技能 +${(s.skills[category] - before).toFixed(1)}、材料原価${yen(cost)}円。`, { cost, gain: s.skills[category] - before });
  }
  developMenu(id) {
    const s = this.state, m = MENUS.get(id);
    if (s.phase !== 'closed') return result(false, 'メニュー開発は閉店後に行えます。');
    if (!m || s.afterHoursMinutes < 60) return result(false, '開発には閉店後の持ち時間が60分必要です。');
    if (s.menu[id].recipeLevel >= 100) return result(false, 'このレシピは完成度の上限です。');
    const recipe = Object.fromEntries(Object.entries(m.recipe).map(([key, n]) => [key, n * 2]));
    if (!this._recipeAvailable(recipe) || s.cash < m.developmentCost) return result(false, '試作2食分の材料と開発費を用意してください。');
    const cost = this._consume(recipe, 'practice'); this._expense('research', m.developmentCost, true); s.afterHoursMinutes -= 60;
    const current = s.menu[id]; current.development = Math.min(100, current.development + 50);
    current.recipeLevel = Math.min(100, current.recipeLevel + 9 * (1 - current.recipeLevel / 125));
    if (!current.unlocked && current.development === 100) { current.unlocked = true; current.enabled = true; }
    this._gainSkill(m.category, 2); this._refresh();
    return result(true, current.unlocked ? `${m.name}のレシピを改良しました。` : `${m.name}の開発が${current.development}%進みました。`, { cost: cost + m.developmentCost, unlocked: current.unlocked });
  }
  postSNS() {
    const s = this.state, m = s.marketing;
    if (s.phase !== 'closed' || s.afterHoursMinutes < 15) return result(false, 'SNS投稿には閉店後の持ち時間が15分必要です。');
    const gain = 0.045 * (1 - m.awareness) / (1 + m.postsToday * 0.7);
    const followers = Math.max(1, Math.round((4 + s.reputation * 1.5) / (1 + m.postsToday * 0.7)));
    m.awareness = clamp(m.awareness + gain, 0, 1); m.followers += followers; m.posts++; m.postsToday++; m.lastPostDay = s.day;
    m.reach += Math.round(20 + m.followers * 0.3); s.afterHoursMinutes -= 15; this._refresh();
    return result(true, `SNSへ投稿しました。認知が少し広がりました。フォロワー +${followers}。`, { awarenessGain: gain, followers });
  }
  setAdBudget(amount) {
    if (!this._canManage()) return result(false, '広告予算は準備中か閉店後に設定できます。');
    if (!validInteger(amount, 0, 20000)) return result(false, '広告予算は1日0〜20,000円です。');
    this.state.marketing.dailyBudget = amount; this._refresh(); return result(true, `営業日の広告予算を${yen(amount)}円に設定しました。月上限は300,000円です。`);
  }
  _runAdvertising() {
    const s = this.state, m = s.marketing;
    const spend = Math.min(m.dailyBudget, s.cash, 300000 - m.monthSpent);
    if (spend <= 0) { m.todayBoost = 0; return; }
    this._expense('advertising', spend, true); m.monthSpent += spend;
    m.todayBoost = Math.min(0.35, Math.log1p(spend / 500) * 0.085);
    m.awareness = clamp(m.awareness + (1 - m.awareness) * Math.log1p(spend / 1000) * 0.012, 0, 1);
    const reach = Math.round(Math.sqrt(spend) * (14 + this._random() * 8));
    m.reach += reach; m.inquiries += Math.round(reach * 0.012 * (0.5 + s.reputation / 5));
  }
  getDemandForecast() {
    const s = this.state, location = LOCATIONS[s.shop.locationId], shop = SHOP_SIZES[s.shop.sizeId];
    const weekday = new Date(`${s.date}T00:00:00Z`).getUTCDay();
    const enabled = MENU.filter(m => s.menu[m.id].enabled && s.menu[m.id].unlocked).map(m => this.getMenuDetails(m.id));
    const avg = key => enabled.length ? enabled.reduce((sum, m) => sum + m[key], 0) / enabled.length : 0;
    const acceptance = avg('acceptance');
    const demand = calculateDemand({ baseDailyCustomers: location.baseDailyCustomers, weekdayFactor: location.weekdayFactors[weekday],
      weatherFactor: s.weather.factor, awareness: s.marketing.awareness, reputation: s.reputation,
      priceAcceptance: acceptance, advertisingBoost: s.marketing.todayBoost, seats: shop.seats, tableCount: shop.tableIds.length });
    return { ...demand, seats: shop.seats, tables: shop.tableIds.length,
      date: s.date, weekday, weather: clone(s.weather), averagePrice: Math.round(avg('price')), averageQuality: Math.round(avg('quality')),
      priceAcceptance: acceptance, note: '人数のシナリオ予測です。満席・品切れ・待ち時間で実際の会計人数は下がります。規模を広げても商圏需要は増えません。' };
  }
  getProcurementOverview() {
    const s = this.state, cap = EQUIPMENT_CATALOG.refrigeration[s.shop.equipment.refrigeration].storageCapacity;
    const storage = Object.fromEntries(['dry', 'cold', 'frozen'].map(kind => [kind, { used: Object.entries(s.inventory).reduce((n, [id, q]) => n + (INGREDIENTS[id].storage === kind ? q * INGREDIENTS[id].volume : 0), 0), capacity: cap[kind] }]));
    const regularOrdered = s.regularOrderMonths.includes(monthKey(s.date));
    return { month: monthKey(s.date), regularOrdered, canRegularOrder: this._canManage() && !regularOrdered,
      purchaseBudget: s.purchaseBudget, purchaseSpent: s.purchaseSpent, budgetRemaining: s.purchaseBudget - s.purchaseSpent,
      prepaid: s.assets.prepaidProcurement, inventoryValue: stockValue(s.stockLots), stockLots: clone(s.stockLots),
      deliveries: clone(s.deliveries).sort((a, b) => a.date.localeCompare(b.date) || a.minute - b.minute || a.id - b.id),
      pendingDelivery: clone(s.pendingDelivery), storage, emergencyMarkup: 0.15, emergencyFee: 1500, emergencyLeadMinutes: 120 };
  }
  setBudget(amount) {
    if (!validInteger(amount, this.state.purchaseSpent, 10000000)) return result(false, '仕入予算は今月の発注済額以上、10,000,000円以下にしてください。');
    this.state.purchaseBudget = amount; this._refresh(); return result(true, `今月の仕入予算を${yen(amount)}円に設定しました。`);
  }
  quoteOrder(cart, mode = 'regular') {
    const s = this.state;
    const fail = message => result(false, message, { cost: 0, total: 0, totalCost: 0, quantities: zeroStock(), costs: zeroStock(), deliveries: [], storageWarnings: [] });
    if (!['regular', 'emergency'].includes(mode) || !isRecord(cart) || Object.keys(cart).some(id => !has(INGREDIENTS, id))) return fail('発注内容を確認してください。');
    if (mode === 'regular' && !this._canManage()) return fail('通常発注は準備中か閉店後に確定します。');
    if (mode === 'regular' && s.regularOrderMonths.includes(monthKey(s.date))) return fail('今月の通常発注は確定済みです。不足分は緊急便で補えます。');
    const quantities = zeroStock(), costs = zeroStock(), deliveries = [], cleanCart = {};
    let ingredientsCost = 0;
    for (const [id, packs] of Object.entries(cart)) {
      if (!validInteger(packs, 0, 1000)) return fail('パック数は0〜1,000の整数で指定してください。');
      if (!packs) continue;
      cleanCart[id] = packs; const item = INGREDIENTS[id], quantity = packs * item.pack;
      const unitCost = mode === 'emergency' ? Math.ceil(item.cost * 1.15) : item.cost;
      quantities[id] = quantity; costs[id] = quantity * unitCost; ingredientsCost += costs[id];
      if (mode === 'emergency') {
        const sameDay = ['open', 'closing'].includes(s.phase) && s.minute + 120 <= CLOSE_MINUTE;
        deliveries.push({ ingredientId: id, quantity, unitCost, date: sameDay ? s.date : addDays(s.date, 1), minute: sameDay ? Math.ceil(s.minute + 120) : OPEN_MINUTE, mode });
      } else {
        const first = addDays(s.date, 1), last = monthEnd(s.date) >= first ? monthEnd(s.date) : first;
        const span = Math.floor((dateValue(last) - dateValue(first)) / DAY_MS);
        // Whole packs are divided across the standing order's delivery dates.
        const count = Math.min(packs, Math.floor(span / item.deliveryEveryDays) + 1);
        for (let i = 0; i < count; i++) {
          const splitPacks = Math.floor(packs / count) + (i < packs % count ? 1 : 0);
          const offset = count <= 1 ? 0 : Math.min(span, Math.floor(i * (span + 1) / count));
          deliveries.push({ ingredientId: id, quantity: splitPacks * item.pack, unitCost, date: addDays(first, offset), minute: OPEN_MINUTE, mode });
        }
      }
    }
    if (!ingredientsCost) return fail('仕入れる食材を1パック以上選んでください。');
    const shipping = mode === 'emergency' ? 1500 : 0, totalCost = ingredientsCost + shipping;
    if (totalCost > s.cash) return fail('発注額が残金を超えています。');
    if (s.purchaseSpent + totalCost > s.purchaseBudget) return fail('今月の仕入予算を超えています。');
    const storageWarnings = [], cap = this.getProcurementOverview().storage;
    const deliveriesByDate = {};
    for (const d of deliveries) { const key = `${d.date}/${INGREDIENTS[d.ingredientId].storage}`; deliveriesByDate[key] = (deliveriesByDate[key] || 0) + d.quantity * INGREDIENTS[d.ingredientId].volume; }
    for (const [key, volume] of Object.entries(deliveriesByDate)) {
      const [date, kind] = key.split('/');
      if (volume > cap[kind].capacity) return fail(`${date}の納品が${kind === 'cold' ? '冷蔵' : kind === 'frozen' ? '冷凍' : '常温'}容量を超えます。数量を減らしてください。`);
      if (volume + cap[kind].used > cap[kind].capacity) storageWarnings.push(`${date}は現在庫と合わせると容量超過の可能性があります。届くまでに保管場所を確保してください。`);
    }
    return result(true, mode === 'regular' ? '今月1回の契約で、食材の期限に合わせて分納します。' : '単価15%割増と送料1,500円。営業中は約2ゲーム時間、閉店後は翌朝に届きます。',
      { cost: totalCost, total: totalCost, totalCost, ingredientsCost, shipping, costs, quantities, cart: cleanCart, mode,
        deliveries: deliveries.sort((a, b) => a.date.localeCompare(b.date) || a.minute - b.minute), storageWarnings });
  }
  placeOrder(cart, mode = 'regular') {
    const q = this.quoteOrder(cart, mode); if (!q.ok) return q;
    const s = this.state; s.cash -= q.ingredientsCost; s.assets.prepaidProcurement += q.ingredientsCost; this._add('procurement', q.ingredientsCost);
    this._expense('shipping', q.shipping, true); s.purchaseSpent += q.totalCost;
    for (const delivery of q.deliveries) { s.deliveries.push({ ...delivery, id: s.nextDeliveryId++ }); s.pendingDelivery[delivery.ingredientId] += delivery.quantity; }
    if (mode === 'regular') { s.regularOrderMonths.push(monthKey(s.date)); this._add('regularOrders', 1); }
    else this._add('emergencyOrders', 1);
    this._refresh(); return result(true, `${yen(q.totalCost)}円を前払いして発注しました。未納の食材はまだ使えません。`, q);
  }
  suggestMonthlyOrder() {
    const s = this.state, forecast = this.getDemandForecast(), enabled = MENU.filter(m => s.menu[m.id].enabled && s.menu[m.id].unlocked);
    const days = Math.max(1, daysInMonth(s.date) - dayOfMonth(s.date));
    const recent = s.history.filter(day => !day.restDay && day.openDays).slice(-7);
    const actualDaily = recent.length ? recent.reduce((sum, day) => sum + day.paid, 0) / recent.length : forecast.expected;
    const expectedSales = recent.length >= 3 ? actualDaily * 0.65 + forecast.expected * 0.35 : forecast.expected;
    const needs = zeroStock();
    for (const menu of enabled) for (const [id, amount] of Object.entries(menu.recipe)) needs[id] += expectedSales * days * amount / Math.max(1, enabled.length) * 1.08;
    const cart = {};
    for (const [id, demand] of Object.entries(needs)) {
      const freshStock = s.stockLots.filter(l => l.ingredientId === id).reduce((n, l) => n + Math.min(l.quantity, Math.max(0, (dateValue(l.expiresDate) - dateValue(s.date)) / DAY_MS) * demand / days), 0);
      const quantity = Math.max(0, demand - freshStock - s.pendingDelivery[id]);
      if (quantity > 0) cart[id] = Math.ceil(quantity / INGREDIENTS[id].pack);
    }
    return cart;
  }
  _receiveDeliveries(events = []) {
    const s = this.state, due = s.deliveries.filter(d => d.date < s.date || (d.date === s.date && d.minute <= s.minute + 1e-8));
    if (!due.length) return;
    const ids = new Set(due.map(d => d.id)); s.deliveries = s.deliveries.filter(d => !ids.has(d.id));
    for (const d of due) {
      const item = INGREDIENTS[d.ingredientId], storage = this.getProcurementOverview().storage[item.storage];
      const accepted = Math.min(d.quantity, Math.max(0, Math.floor((storage.capacity - storage.used + 1e-8) / item.volume)));
      s.assets.prepaidProcurement -= d.quantity * d.unitCost; this._add('stockReceived', d.quantity * d.unitCost);
      s.pendingDelivery[d.ingredientId] -= d.quantity; s.lastDelivery[d.ingredientId] += accepted;
      if (accepted) { s.stockLots.push({ id: s.nextLotId++, ingredientId: d.ingredientId, quantity: accepted, unitCost: d.unitCost, receivedDate: s.date, expiresDate: addDays(s.date, item.shelfLifeDays), source: d.mode }); s.inventory[d.ingredientId] += accepted; }
      const waste = d.quantity - accepted;
      if (waste) { this._add('ingredientCost', waste * d.unitCost); this._add('wasteCost', waste * d.unitCost); this._add('waste', waste); }
      events.push({ type: 'delivery', ingredientId: d.ingredientId, quantity: accepted, waste,
        message: `${item.name}が${accepted}${item.unit}届きました。${waste ? `容量不足の${waste}${item.unit}は受入廃棄です。` : ''}` });
    }
  }
  _expireStock() {
    const s = this.state;
    for (const lot of s.stockLots.filter(l => l.expiresDate <= s.date)) {
      s.inventory[lot.ingredientId] -= lot.quantity;
      this._add('ingredientCost', lot.quantity * lot.unitCost); this._add('wasteCost', lot.quantity * lot.unitCost); this._add('waste', lot.quantity);
    }
    s.stockLots = s.stockLots.filter(l => l.expiresDate > s.date);
  }
  availableServings(menuId) {
    const m = MENUS.get(menuId); return m ? Math.min(...Object.entries(m.recipe).map(([id, amount]) => Math.floor(this.state.inventory[id] / amount))) : 0;
  }
  getRecoveryStatus() {
    const s = this.state, menus = MENU.filter(m => s.menu[m.id].enabled && s.menu[m.id].unlocked);
    const tomorrow = Object.fromEntries(Object.keys(INGREDIENTS).map(id => [id, s.inventory[id] + s.deliveries.filter(d => d.ingredientId === id && d.date <= addDays(s.date, 1)).reduce((n, d) => n + d.quantity, 0)]));
    const canSellNow = menus.some(m => this.availableServings(m.id) > 0), canSellTomorrow = menus.some(m => Object.entries(m.recipe).every(([id, n]) => tomorrow[id] >= n));
    const minimumRestockCost = menus.length ? Math.min(...menus.map(m => Object.entries(m.recipe).reduce((sum, [id, n]) => sum + Math.ceil(Math.max(0, n - tomorrow[id]) / INGREDIENTS[id].pack) * INGREDIENTS[id].pack * Math.ceil(INGREDIENTS[id].cost * 1.15), 1500))) : 0;
    const canAffordRestock = menus.length > 0 && s.cash >= minimumRestockCost;
    return { canSellNow, canSellTomorrow, minimumRestockCost, canAffordRestock, canContinue: canSellNow || canSellTomorrow || canAffordRestock,
      stranded: this._canManage() && !(canSellNow || canSellTomorrow || canAffordRestock) };
  }
  _activeStaff(role) {
    const s = this.state;
    return ['open', 'closing'].includes(s.phase) && s.elapsed * MINUTES_PER_SECOND < s.staff.shiftHours[role] * 60 ? s.staff.shift[role] : 0;
  }
  _recordStaff(role, kind, customer = null, station = null) {
    const s = this.state, action = { kind, tableId: customer?.table ?? null, station, at: s.elapsed, staffIndex: Math.floor(s.elapsed / 4) % Math.max(1, s.staff.shift[role]) };
    s.staff.lastActions[role].push(action); s.staff.lastActions[role] = s.staff.lastActions[role].slice(-6); s.staff.lastAction = action;
  }
  _tickStaff(dt, events) {
    const s = this.state;
    for (const role of ROLES) {
      const count = this._activeStaff(role); if (!count) continue;
      s.staff.timers[role] += dt;
      const cadence = (role === 'hall' ? 6 : 5) / count;
      if (s.staff.timers[role] + 1e-8 < cadence) continue;
      s.staff.timers[role] = Math.max(0, s.staff.timers[role] - cadence);
      let action = null, customer = null, station = null, detail = null;
      if (role === 'hall') {
        customer = s.customers.find(c => c.status === 'paying');
        if (customer) { action = 'checkout'; detail = this.checkout(customer.id); }
        if (!detail) {
          customer = s.customers.find(c => c.status === 'ordered' && Object.values(s.jobs).some(j => j?.ready && this._dishMatches(j, c)));
          if (customer) { station = MENUS.get(customer.menuId).station; action = 'serve'; detail = this._serveDish(customer, s.jobs[station]); if (detail.ok) s.jobs[station] = null; }
        }
        if (!detail) { customer = s.customers.find(c => c.status === 'waiting'); if (customer) { action = 'order'; detail = this.takeOrder(customer.id); } }
        if (!detail && s.dirtyTables.length) { const tableId = s.dirtyTables[0]; action = 'clean'; customer = { table: tableId }; detail = this.cleanTable(tableId); }
      } else {
        customer = s.customers.find(c => c.status === 'ordered' && !s.jobs[MENUS.get(c.menuId).station] && !this._hasDishFor(c) && this.availableServings(c.menuId) >= c.quantity);
        if (customer) { action = 'cook'; station = MENUS.get(customer.menuId).station; detail = this.startCooking(customer.menuId, customer.quantity, customer.id); }
      }
      if (detail?.ok) { this._recordStaff(role, action, customer, station); events.push({ type: 'staffAction', role, kind: action, table: customer?.table, message: `${STAFF_ROLES[role].name}が${action === 'cook' ? '調理' : action === 'serve' ? '配膳' : action === 'checkout' ? '会計' : action === 'clean' ? '片づけ' : '注文受付'}を行いました。` }); }
    }
    s.staff.timer = s.staff.timers.hall;
  }
  _makeArrivalSchedule() {
    const s = this.state, forecast = this.getDemandForecast();
    let people = Math.max(0, Math.round(forecast.potential * (0.78 + this._random() * 0.44)));
    const schedule = [];
    while (people > 0) {
      const choice = this._random(); let quantity = choice < 0.44 ? 1 : choice < 0.82 ? 2 : choice < 0.94 ? 3 : 4;
      quantity = Math.min(quantity, people); people -= quantity;
      const p = this._random(), fraction = this._random();
      const minute = p < 0.16 ? 15 + fraction * 105 : p < 0.61 ? 120 + fraction * 180 : p < 0.88 ? 300 + fraction * 120 : 420 + fraction * 75;
      schedule.push({ at: minute / MINUTES_PER_SECOND, quantity });
    }
    schedule.sort((a, b) => a.at - b.at);
    if (schedule.length) schedule[0].at = 5;
    s.arrivalSchedule = schedule; s.nextArrival = schedule[0]?.at || 0;
  }
  openDay() {
    const s = this.state;
    if (s.phase !== 'prep') return result(false, '開店できるのは営業準備中だけです。');
    s.staff.shift = clone(s.staff.hired); s.staff.shiftHours = clone(s.staff.hours);
    s.staff.timer = 0; s.staff.timers = { hall: 0, kitchen: 0 }; s.staff.lastAction = null; s.staff.lastActions = { hall: [], kitchen: [] };
    s.shop.shiftSizeId = s.shop.sizeId; s.phase = 'open'; s.restToday = false; s.minute = OPEN_MINUTE;
    this._add('openDays', 1); this._runAdvertising(); this._makeArrivalSchedule(); this._refresh();
    return result(true, `${s.date}の営業をはじめました。`, { forecast: this.getDemandForecast() });
  }
  requestClosing() {
    if (this.state.phase !== 'open') return result(false, 'いまは新規受付を終了できません。');
    this.state.phase = 'closing'; this.state.arrivalSchedule = []; this.state.nextArrival = 0; this._refresh();
    return result(true, '新規受付を終了しました。店内のお客さまの対応を終えたら精算しましょう。');
  }
  _lostDemand(quantity, reason) { this._add('lost', quantity); this._add(reason, quantity); }
  _spawnCustomer(quantity = 1) {
    const s = this.state;
    if (s.phase !== 'open' || !validInteger(quantity, 1, 4)) return false;
    this._add('arrivals', quantity); this._add('groups', 1);
    const enabled = MENU.filter(m => s.menu[m.id].enabled && s.menu[m.id].unlocked);
    if (!enabled.length) { this._lostDemand(quantity, 'lostStock'); return false; }
    // Preferences are chosen before stock checks; out-of-stock demand is a lost opportunity.
    const menu = enabled[Math.floor(this._random() * enabled.length)], details = this.getMenuDetails(menu.id);
    if (this._random() > details.acceptance) { this._lostDemand(quantity, 'lostPrice'); return false; }
    if (this.availableServings(menu.id) < quantity) { this._lostDemand(quantity, 'lostStock'); return false; }
    const table = SHOP_SIZES[s.shop.sizeId].tableIds.find(id => !s.dirtyTables.includes(id) && !s.customers.some(c => c.table === id && c.status !== 'leaving'));
    if (!table) { this._lostDemand(quantity, 'lostFull'); return false; }
    const sequence = s.nextCustomerId++, waitTotal = (16 + this._random() * 6) / MINUTES_PER_SECOND;
    const c = { id: `c${sequence}`, name: NAMES[(sequence - 1) % NAMES.length], table, menuId: menu.id,
      quantity, partySize: quantity, unitPrice: s.menu[menu.id].price, amount: s.menu[menu.id].price * quantity,
      status: 'arriving', waitRemaining: waitTotal, waitTotal, arrivalRemaining: 4, eatRemaining: 0, leaveRemaining: 0,
      timeWaited: 0, rating: 0, quality: details.quality, patienceFactor: 1, style: (sequence - 1) % 6 };
    s.customers.push(c); s.guestsSpawned += quantity; s.groupsSpawned++; this._add('admitted', quantity);
    if (s.marketing.todayBoost && this._random() < s.marketing.todayBoost) s.marketing.attributedVisits += quantity;
    return c;
  }
  tick(dtSeconds) {
    if (!validNumber(dtSeconds, 0, 3600)) return result(false, '経過時間が正しくありません。', { events: [] });
    const events = [];
    if (!['open', 'closing'].includes(this.state.phase) || !dtSeconds) return result(true, '', { events });
    let remaining = dtSeconds;
    while (remaining > 1e-8) { const step = Math.min(0.5, remaining); this._tickStep(step, events); remaining -= step; }
    this._refresh(); return result(true, '', { events });
  }
  _tickStep(dt, events) {
    const s = this.state; s.elapsed += dt; s.minute = Math.min(CLOSE_MINUTE, OPEN_MINUTE + s.elapsed * MINUTES_PER_SECOND);
    this._receiveDeliveries(events);
    if (s.phase === 'open' && s.minute >= CLOSE_MINUTE - 1e-8) { s.minute = CLOSE_MINUTE; s.phase = 'closing'; s.arrivalSchedule = []; events.push({ type: 'closing', message: '18:00になりました。新規受付を終了します。' }); }
    for (const [station, job] of Object.entries(s.jobs)) {
      if (!job || job.ready) continue;
      job.remaining = Math.max(0, job.remaining - dt);
      if (job.remaining < 1e-8) { job.remaining = 0; job.ready = true; events.push({ type: 'dishReady', station, menuId: job.menuId, quantity: job.quantity, message: `${MENUS.get(job.menuId).name}が${job.quantity}人分できました。` }); }
    }
    for (const c of s.customers) {
      if (c.status === 'arriving') {
        c.arrivalRemaining = Math.max(0, c.arrivalRemaining - dt);
        if (c.arrivalRemaining < 1e-8) { c.arrivalRemaining = 0; c.status = 'waiting'; events.push({ type: 'customerWaiting', customerId: c.id, table: c.table }); }
      } else if (['waiting', 'ordered', 'paying'].includes(c.status)) {
        c.waitRemaining = Math.max(0, c.waitRemaining - dt); if (c.status !== 'paying') c.timeWaited += dt;
        if (c.waitRemaining <= 0) { this._loseCustomer(c); events.push({ type: 'customerLost', customerId: c.id, quantity: c.quantity, message: `${c.name}さんの組が待ちきれずに帰りました。` }); }
      } else if (c.status === 'eating') {
        c.eatRemaining = Math.max(0, c.eatRemaining - dt);
        if (c.eatRemaining <= 0) { c.status = 'paying'; c.waitTotal = 14 / MINUTES_PER_SECOND; c.waitRemaining = c.waitTotal; events.push({ type: 'checkoutReady', customerId: c.id, message: `${c.name}さんの組がお会計を待っています。` }); }
      } else if (c.status === 'leaving') c.leaveRemaining = Math.max(0, c.leaveRemaining - dt);
    }
    s.customers = s.customers.filter(c => c.status !== 'leaving' || c.leaveRemaining > 0);
    this._tickStaff(dt, events);
    if (s.phase === 'open') {
      while (s.arrivalSchedule.length && s.arrivalSchedule[0].at <= s.elapsed + 1e-8) {
        const arrival = s.arrivalSchedule.shift(), guest = this._spawnCustomer(arrival.quantity);
        if (guest) events.push({ type: 'customerArrived', customerId: guest.id, table: guest.table, quantity: guest.quantity });
      }
      s.nextArrival = s.arrivalSchedule.length ? Math.max(0, s.arrivalSchedule[0].at - s.elapsed) : 0;
    }
  }
  takeOrder(customerId) {
    const c = this.state.customers.find(guest => guest.id === customerId);
    if (!c || c.status !== 'waiting') return result(false, 'このお客さまは注文を待っていません。');
    c.status = 'ordered'; c.unitPrice = this.state.menu[c.menuId].price; c.amount = c.unitPrice * c.quantity;
    c.waitTotal = 22 / MINUTES_PER_SECOND; c.waitRemaining = c.waitTotal;
    this._gainSkill('service', 0.035 * c.quantity);
    return result(true, `${c.name}さん：${MENUS.get(c.menuId).name}を${c.quantity}人分お願いします。`, { customer: clone(c), menu: MENUS.get(c.menuId) });
  }
  _dishMatches(dish, c) { return dish.menuId === c.menuId && dish.quantity === c.quantity && (dish.customerId === null || dish.customerId === c.id); }
  _hasDishFor(c) { return [this.state.hand, ...Object.values(this.state.jobs)].some(d => d && this._dishMatches(d, c)); }
  getCookingDuration(menuId, quantity = 1) {
    const m = MENUS.get(menuId); if (!m) return 0;
    const s = this.state, equipment = EQUIPMENT_CATALOG[m.station][s.shop.equipment[m.station]];
    const skillFactor = 1.15 - s.skills[m.category] * 0.004;
    const assistance = 1 - Math.min(0.18, this._activeStaff('kitchen') * 0.09);
    const batch = m.duration * (1 + (clamp(quantity, 1, 4) - 1) * 0.58) * equipment.speedFactor * skillFactor * assistance;
    const capacityLimit = quantity / equipment.capacity * 60 / MINUTES_PER_SECOND;
    return Math.round(Math.max(1, batch, capacityLimit) * 10) / 10;
  }
  startCooking(menuId, quantity = null, customerId = null) {
    const s = this.state, m = MENUS.get(menuId);
    if (!['open', 'closing'].includes(s.phase)) return result(false, '開店後に調理をはじめられます。');
    if (!m || !s.menu[menuId].unlocked || !s.menu[menuId].enabled) return result(false, '販売中のメニューを選んでください。');
    if (s.jobs[m.station]) return result(false, 'この設備は使用中です。完成品を受け取ってください。');
    const customer = customerId === null ? s.customers.find(c => c.status === 'ordered' && c.menuId === menuId && !this._hasDishFor(c)) : s.customers.find(c => c.id === customerId && c.status === 'ordered' && c.menuId === menuId);
    if (customerId !== null && !customer) return result(false, '調理する注文が見つかりません。');
    if (customer && this._hasDishFor(customer)) return result(false, 'この組の料理は準備済みです。');
    const count = quantity ?? customer?.quantity ?? 1;
    if (!validInteger(count, 1, 4) || (customer && count !== customer.quantity)) return result(false, '注文の人数と調理数を合わせてください。');
    const recipe = Object.fromEntries(Object.entries(m.recipe).map(([id, n]) => [id, n * count]));
    if (!this._recipeAvailable(recipe)) return result(false, `${count}人分の材料が足りません。`);
    const quality = this.getMenuDetails(menuId).quality, cost = this._consume(recipe), duration = this.getCookingDuration(menuId, count);
    s.jobs[m.station] = { menuId, quantity: count, customerId: customer?.id ?? null, quality, cost, total: duration, remaining: duration, ready: false };
    this._gainSkill(m.category, 0.075 * count); s.menu[menuId].recipeLevel = Math.min(100, s.menu[menuId].recipeLevel + 0.02 * count);
    return result(true, `${m.name}を${count}人分準備しています。`, { station: m.station, duration, quantity: count, customerId: customer?.id ?? null });
  }
  collectDish(station) {
    const s = this.state;
    if (!['coffee', 'kitchen'].includes(station)) return result(false, '設備が見つかりません。');
    if (s.hand) return result(false, 'トレーがいっぱいです。先に配膳してください。');
    const job = s.jobs[station]; if (!job || !job.ready) return result(false, job ? 'まだ準備中です。' : '受け取れる料理はありません。');
    const { menuId, quantity, customerId, quality, cost } = job;
    s.hand = { menuId, quantity, customerId, quality, cost }; s.jobs[station] = null;
    return result(true, `${MENUS.get(menuId).name}を${quantity}人分トレーにのせました。`, { menuId, quantity });
  }
  _serveDish(c, dish) {
    if (!c || c.status !== 'ordered') return result(false, '注文を受けたお客さまに配膳してください。');
    if (!dish || !this._dishMatches(dish, c)) return result(false, `ご注文は${MENUS.get(c.menuId).name} ${c.quantity}人分です。`);
    const fair = this.getMenuDetails(c.menuId).fairPrice;
    c.quality = dish.quality;
    c.rating = clamp(2.25 + dish.quality * 0.032 + this.state.skills.service * 0.005 - Math.max(0, c.timeWaited * MINUTES_PER_SECOND - 6) * 0.045 - Math.max(0, c.unitPrice / fair - 1) * 0.8, 1, 5);
    c.status = 'eating'; c.eatRemaining = (28 + this._random() * 17) / MINUTES_PER_SECOND; c.waitRemaining = 0;
    this._add('served', c.quantity); this._add('servedGroups', 1); this._gainSkill('service', 0.06 * c.quantity);
    return result(true, `${c.name}さんの組へ${c.quantity}人分お届けしました。`, { rating: c.rating, quantity: c.quantity });
  }
  serve(customerId) {
    const s = this.state, c = s.customers.find(guest => guest.id === customerId);
    if (!s.hand) return result(false, '料理を受け取ってから配膳してください。');
    const answer = this._serveDish(c, s.hand); if (answer.ok) s.hand = null; return answer;
  }
  checkout(customerId) {
    const s = this.state, c = s.customers.find(guest => guest.id === customerId);
    if (!c || c.status !== 'paying') return result(false, 'お会計を待っているお客さまはいません。');
    const rating = clamp(c.rating - (c.waitTotal - c.waitRemaining) * MINUTES_PER_SECOND * 0.025, 1, 5), amount = c.amount;
    s.cash += amount; this._add('revenue', amount); this._add('paid', c.quantity); this._add('paidGroups', 1);
    this._add('ratingTotal', rating * c.quantity); this._add('ratingCount', c.quantity);
    s.lifetimeServed += c.quantity; s.lifetimeRevenue += amount; s.menu[c.menuId].salesCount += c.quantity;
    s.reputation = clamp(s.reputation * 0.94 + rating * 0.06, 0, 5);
    if (rating >= 4) { s.marketing.awareness = clamp(s.marketing.awareness + (1 - s.marketing.awareness) * c.quantity * 0.001, 0, 1); s.marketing.followers += c.quantity; }
    c.status = 'leaving'; c.leaveRemaining = 4; c.waitRemaining = 0; this._dirty(c.table); this._refresh();
    return result(true, `${c.quantity}名さまから${yen(amount)}円を受け取りました。`, { amount, price: c.unitPrice, unitPrice: c.unitPrice, quantity: c.quantity, tip: 0, rating, debtPayment: 0 });
  }
  _dirty(table) { if (!this.state.dirtyTables.includes(table)) this.state.dirtyTables.push(table); }
  _loseCustomer(c, reason = 'lostWait') {
    if (c.status === 'leaving') return;
    if (['ordered', 'eating', 'paying'].includes(c.status)) this._dirty(c.table);
    this._lostDemand(c.quantity, reason);
    this.state.reputation = clamp(this.state.reputation - 0.025 * c.quantity, 0, 5);
    c.status = 'leaving'; c.leaveRemaining = 4; c.waitRemaining = 0;
  }
  declineOrder(customerId) {
    const c = this.state.customers.find(guest => guest.id === customerId);
    if (!c || !['waiting', 'ordered'].includes(c.status)) return result(false, '注文待ちのお客さまに品切れをお伝えできます。');
    this._loseCustomer(c, 'lostStock'); return result(true, `${c.name}さんの組に品切れをお伝えしました。`);
  }
  cleanTable(tableId) {
    const s = this.state;
    if (!s.dirtyTables.includes(tableId)) return result(false, 'このテーブルはきれいです。');
    if (s.customers.some(c => c.table === tableId && c.status !== 'leaving')) return result(false, 'お客さまが席にいらっしゃいます。');
    if (s.elapsed + 1e-8 < s.cleaningReadyAt) return result(false, '洗い場で前の食器を片づけています。');
    const equipment = EQUIPMENT_CATALOG.washing[s.shop.equipment.washing];
    s.cleaningReadyAt = s.elapsed + 60 / equipment.capacity / MINUTES_PER_SECOND;
    s.dirtyTables = s.dirtyTables.filter(id => id !== tableId); this._add('cleaned', 1); return result(true, `テーブル${tableId}を片づけました。`);
  }
  _discardDish(dish) { this._add('waste', dish.quantity); this._add('wasteCost', dish.cost); }
  discardHand() {
    if (!this.state.hand) return result(false, 'トレーに料理はありません。');
    this._discardDish(this.state.hand); this.state.hand = null; return result(true, '料理を廃棄しました。調理時の原価は戻りません。');
  }
  closeDay() {
    const s = this.state;
    if (!['open', 'closing'].includes(s.phase)) return result(false, '閉店できるのは営業中だけです。');
    for (const c of s.customers) if (c.status !== 'leaving') this._loseCustomer(c);
    for (const dish of [s.hand, ...Object.values(s.jobs)]) if (dish) this._discardDish(dish);
    s.customers = []; s.jobs = { coffee: null, kitchen: null }; s.hand = null; s.arrivalSchedule = []; s.nextArrival = 0;
    // A same-day courier still arrives before the next morning if the shop closes early.
    s.minute = CLOSE_MINUTE; this._receiveDeliveries(); this._add('days', 1); this._accrueDay(); s.phase = 'closed';
    s.marketing.awareness = clamp(s.marketing.awareness * 0.997, 0, 1); this._refresh();
    s.history.push(this.getSummary()); s.history = s.history.slice(-90); this._refresh();
    return result(true, `${s.date}の営業を終了しました。経費は発生計上し、月末に支払います。`, { summary: this.getSummary() });
  }
  restDay() {
    const s = this.state;
    if (s.phase !== 'prep') return result(false, '休業は営業準備中に選べます。');
    s.restToday = true; s.staff.shift = { hall: 0, kitchen: 0 }; s.staff.shiftHours = clone(s.staff.hours);
    s.shop.shiftSizeId = s.shop.sizeId; s.phase = 'closing';
    return this.closeDay();
  }
  nextDay() {
    const s = this.state;
    if (s.phase !== 'closed') return result(false, '閉店の精算を済ませてください。');
    const oldMonth = monthKey(s.date); this._refresh();
    s.day++; s.date = addDays(s.date, 1); s.phase = 'prep'; s.minute = OPEN_MINUTE; s.elapsed = 0;
    s.staff.shift = { hall: 0, kitchen: 0 }; s.staff.timers = { hall: 0, kitchen: 0 }; s.staff.timer = 0;
    s.staff.lastAction = null; s.staff.lastActions = { hall: [], kitchen: [] }; s.shop.shiftSizeId = null;
    s.afterHoursMinutes = 120; s.marketing.postsToday = 0; s.marketing.todayBoost = 0;
    s.guestsSpawned = 0; s.groupsSpawned = 0; s.restToday = false; s.dirtyTables = []; s.cleaningReadyAt = 0; s.lastDelivery = zeroStock();
    if (oldMonth !== monthKey(s.date)) {
      s.purchaseSpent = 0; s.marketing.monthSpent = 0;
      s.months[monthKey(s.date)] = { ...counters(), month: monthKey(s.date), startCash: s.cash, closingCash: s.cash, settled: false };
    }
    s.totals = dayTotals(s);
    const r = this._random(); s.weather = r < 0.58 ? { id: 'clear', name: '晴れ', factor: 1 } : r < 0.82 ? { id: 'cloud', name: 'くもり', factor: 0.96 } : { id: 'rain', name: '雨', factor: 0.77 };
    this._expireStock(); const events = []; this._receiveDeliveries(events); this._refresh();
    return result(true, `${s.date}。納品と期限を確認して開店しましょう。`, { deliveries: clone(s.lastDelivery), events });
  }
  _autoOwnerStep() {
    const s = this.state;
    if (s.hand) { const c = s.customers.find(c => c.status === 'ordered' && this._dishMatches(s.hand, c)); if (c) return this.serve(c.id); return this.discardHand(); }
    const paying = s.customers.find(c => c.status === 'paying'); if (paying) return this.checkout(paying.id);
    const ready = Object.entries(s.jobs).find(([, job]) => job?.ready); if (ready) return this.collectDish(ready[0]);
    const waiting = s.customers.find(c => c.status === 'waiting'); if (waiting) return this.takeOrder(waiting.id);
    const order = s.customers.find(c => c.status === 'ordered' && !this._hasDishFor(c) && !s.jobs[MENUS.get(c.menuId).station]);
    if (order) return this.availableServings(order.menuId) >= order.quantity ? this.startCooking(order.menuId, order.quantity, order.id) : this.declineOrder(order.id);
    if (s.dirtyTables.length) return this.cleanTable(s.dirtyTables[0]);
    return null;
  }
  simulateDay() {
    if (this.state.phase !== 'prep') return result(false, '自動営業は準備中に選べます。');
    const opened = this.openDay(); if (!opened.ok) return opened;
    let ownerTimer = 0;
    // The same timed jobs, stock lots, guests, patience and checkout actions are used.
    // This only supplies the owner's ordinary actions; it never credits synthetic sales.
    for (let elapsed = 0; elapsed < 1400; elapsed++) {
      this.tick(1); ownerTimer += 1;
      const cadence = 4.5 - this.state.skills.service * 0.018;
      if (ownerTimer >= cadence) { ownerTimer -= cadence; this._autoOwnerStep(); }
      if (this.state.phase === 'closing' && !this.state.customers.some(c => c.status !== 'leaving') && !this.state.hand && !Object.values(this.state.jobs).some(Boolean)) break;
    }
    const closed = this.closeDay();
    return result(closed.ok, 'この日の注文・調理・配膳・会計を同じ接客エンジンで自動計算しました。', { summary: closed.summary });
  }
}
