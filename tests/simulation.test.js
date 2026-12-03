import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CafeSimulation, INGREDIENTS, MENU, LOCATIONS, SHOP_SIZES, STAFF_ROLES,
  EQUIPMENT_CATALOG, DEFAULT_OPENING_PLAN, SAVE_VERSION, CLOSE_MINUTE,
  MINUTES_PER_SECOND, quoteOpening, loanPayment,
} from '../src/simulation.js';

const menuFor = id => MENU.find(m => m.id === id);
const totalStockValue = sim => sim.state.stockLots.reduce((n, l) => n + l.quantity * l.unitCost, 0);
const restore = sim => { const copy = new CafeSimulation(sim.serialize()); assert.deepEqual(copy.state, sim.state); return copy; };
function closeRest(sim) { assert.equal(sim.restDay().ok, true); }
function advanceTo(sim, date) {
  while (sim.state.date < date) { if (sim.state.phase === 'prep') closeRest(sim); assert.equal(sim.nextDay().ok, true); }
  assert.equal(sim.state.date, date);
}
function firstOrder(sim, seed = null) {
  if (seed !== null) sim.state.seed = seed;
  assert.equal(sim.openDay().ok, true);
  for (let i = 0; i < 850 && !sim.state.customers.some(c => c.status === 'waiting'); i++) sim.tick(1);
  const c = sim.state.customers.find(c => c.status === 'waiting');
  assert.ok(c, 'a deterministic scheduled party reaches its table');
  assert.equal(sim.takeOrder(c.id).ok, true); sim.requestClosing(); return c;
}
function serveParty(sim, c) {
  const answer = sim.startCooking(c.menuId, c.quantity, c.id); assert.equal(answer.ok, true, answer.message);
  sim.tick(answer.duration); assert.equal(sim.collectDish(menuFor(c.menuId).station).ok, true); assert.equal(sim.serve(c.id).ok, true);
}
function receipt(sim, c) { sim.tick(c.eatRemaining + 0.01); assert.equal(c.status, 'paying'); const r = sim.checkout(c.id); assert.equal(r.ok, true); return r; }
function assertCash(sim) {
  const s = sim.state, l = s.lifetime;
  assert.equal(s.cash, s.openingCash + l.revenue - l.expensesPaid - l.procurement - l.capitalSpending - l.depositAdded - l.loanPrincipalPaid - l.loanInterestPaid - l.ownerDraw);
  assert.equal(s.loan.balance + s.loan.totalPrincipalPaid, s.loan.originalPrincipal);
  assert.equal(s.loan.interestDue + s.loan.totalInterestPaid, s.loan.totalInterestAccrued);
  assert.equal(totalStockValue(sim), quoteOpening(s.openingPlan).openingStockCost + l.stockReceived - l.ingredientCost);
}

test('opening funds reconcile for location, size, fitout and every equipment tier', () => {
  assert.equal(SAVE_VERSION, 4); assert.equal(MINUTES_PER_SECOND, 0.6);
  for (const locationId of Object.keys(LOCATIONS)) for (const sizeId of Object.keys(SHOP_SIZES)) for (const rank of ['basic', 'standard', 'premium']) {
    const plan = { locationId, sizeId, equipment: Object.fromEntries(Object.keys(EQUIPMENT_CATALOG).map(k => [k, rank])) };
    const q = quoteOpening(plan), sim = new CafeSimulation(null, plan);
    assert.equal(q.ownCapital + q.loanPrincipal, q.investment + q.workingCash);
    assert.equal(sim.state.cash, q.workingCash); assert.equal(sim.state.loan.balance, q.loanPrincipal);
    assert.equal(totalStockValue(sim), q.openingStockCost); assert.equal(sim.state.assets.deposit, q.deposit);
    assert.equal(sim.state.assets.prepaidRent, q.monthlyRent); assertCash(sim); restore(sim);
    assert.equal(sim.getDemandForecast().expected, q.estimatedDailyCustomers);
    assert.deepEqual(sim.getDemandForecast().range, q.estimatedDailyRange);
  }
  assert.ok(quoteOpening({ locationId: 'city' }).loanPrincipal > quoteOpening().loanPrincipal);
  assert.ok(quoteOpening({ propertyType: 'shell' }).fitoutCost > quoteOpening().fitoutCost);
  assert.equal(loanPayment(1200000, 0, 12), 100000);
});

test('excess owner capital stays as cash and a debt-free opening accrues no loan interest', () => {
  const sim = new CafeSimulation(null, { ownCapital: 10000000 });
  const q = quoteOpening({ ownCapital: 10000000 });
  assert.equal(sim.state.loan.balance, 0); assert.equal(sim.state.cash, 10000000 - q.investment);
  closeRest(sim); assert.equal(sim.state.loan.interestDue, 0); assertCash(sim); restore(sim);
});

test('a four-person party consumes and pays four recipes through the manual service loop', () => {
  const sim = new CafeSimulation(), initialCash = sim.state.cash;
  const c = firstOrder(sim, 6); assert.equal(c.quantity, 4); assert.equal(c.partySize, 4);
  const stock = { ...sim.state.inventory }, menu = menuFor(c.menuId), unitPrice = sim.state.menu[c.menuId].price;
  assert.equal(sim.setMenuPrice(c.menuId, 999).ok, false);
  serveParty(sim, c);
  for (const [id, n] of Object.entries(menu.recipe)) assert.equal(sim.state.inventory[id], stock[id] - n * 4);
  assert.equal(sim.state.cash, initialCash, 'a served meal is not a paid sale');
  const paid = receipt(sim, c);
  assert.equal(paid.amount, unitPrice * 4); assert.equal(paid.tip, 0); assert.equal(sim.state.totals.paid, 4); assert.equal(sim.state.totals.paidGroups, 1);
  assert.equal(sim.state.cash, initialCash + unitPrice * 4); assert.equal(sim.cleanTable(c.table).ok, true);
  assert.equal(sim.closeDay().ok, true); assert.equal(sim.state.totals.tips, 0); assert.equal(sim.state.totals.loanPrincipalPaid, 0);
  assertCash(sim); restore(sim);
  sim.nextDay(); const c2 = firstOrder(sim); serveParty(sim, c2); receipt(sim, c2); sim.closeDay(); assertCash(sim); restore(sim);
});

test('invalid actions, duplicate checkout and duplicate close are atomic', () => {
  const sim = new CafeSimulation(), c = firstOrder(sim);
  for (const action of [() => sim.startCooking('constructor'), () => sim.startCooking(c.menuId, 4, c.id), () => sim.collectDish('nope'), () => sim.checkout(c.id), () => sim.nextDay()]) {
    const before = sim.serialize(); assert.equal(action().ok, false); assert.equal(sim.serialize(), before);
  }
  serveParty(sim, c); receipt(sim, c);
  let before = sim.serialize(); assert.equal(sim.checkout(c.id).ok, false); assert.equal(sim.serialize(), before);
  sim.closeDay(); before = sim.serialize(); assert.equal(sim.closeDay().ok, false); assert.equal(sim.serialize(), before);
});

test('a timed-out party makes no sale and records lost people rather than lost groups', () => {
  const sim = new CafeSimulation(), c = firstOrder(sim, 6), cash = sim.state.cash;
  sim.tick(c.waitRemaining + 5);
  assert.equal(sim.state.customers.length, 0); assert.equal(sim.state.totals.lostWait, 4);
  assert.equal(sim.state.totals.revenue, 0); assert.equal(sim.state.cash, cash); assert.ok(sim.state.dirtyTables.includes(c.table));
  sim.closeDay(); restore(sim);
});

test('18:00 stops new parties while existing jobs and payments can finish', () => {
  const sim = new CafeSimulation(); sim.openDay();
  const r = sim.tick((CLOSE_MINUTE - 540) / MINUTES_PER_SECOND);
  assert.equal(sim.state.phase, 'closing'); assert.equal(sim.state.minute, CLOSE_MINUTE);
  assert.equal(r.events.filter(e => e.type === 'closing').length, 1);
  const admitted = sim.state.guestsSpawned; sim.tick(120); assert.equal(sim.state.guestsSpawned, admitted);
  sim.closeDay(); restore(sim);
});

test('daily accrual defers cash payments and consumes first-month prepaid rent exactly once', () => {
  const sim = new CafeSimulation(), q = quoteOpening(), cash = sim.state.cash;
  closeRest(sim); assert.equal(sim.state.cash, cash); assert.ok(sim.state.debt > 0); assert.ok(sim.state.loan.interestDue > 0);
  advanceTo(sim, '2027-01-31'); closeRest(sim);
  const month = sim.getMonthlyReport();
  assert.equal(month.days, 31); assert.equal(month.openDays, 0);
  assert.equal(month.rent, q.monthlyRent); assert.equal(month.utilities, q.monthlyUtilities); assert.equal(month.other, q.monthlyOther);
  assert.equal(month.prepaidRentUsed, q.prepaidRent); assert.equal(sim.state.assets.prepaidRent, 0);
  assert.equal(month.expensesPaid, q.monthlyUtilities + q.monthlyOther);
  assert.equal(month.loanPrincipalPaid + month.loanInterestPaid, q.monthlyPayment);
  assert.equal(month.ownerDraw, 150000);
  assert.equal(month.netProfit, -month.ingredientCost - month.expenses - month.interestAccrued);
  assert.equal(sim.state.cash, cash - q.monthlyUtilities - q.monthlyOther - q.monthlyPayment - 150000);
  assert.equal(month.interestAccrued, Math.floor(q.loanPrincipal * 0.04 * 31 / 365));
  assert.equal(sim.state.loan.principalArrears, 0); assertCash(sim); restore(sim);
});

test('a new calendar month resets monthly order/ad spend and charges the full second-month rent', () => {
  const sim = new CafeSimulation(); sim.placeOrder({ beans: 1 }); sim.setAdBudget(1000); sim.simulateDay();
  advanceTo(sim, '2027-02-01');
  assert.equal(sim.state.purchaseSpent, 0); assert.equal(sim.state.marketing.monthSpent, 0); assert.equal(sim.getProcurementOverview().canRegularOrder, true);
  assert.equal(sim.state.purchaseBudget, 200000); assert.equal(sim.placeOrder({ beans: 1 }).ok, true);
  advanceTo(sim, '2027-02-28'); closeRest(sim);
  const feb = sim.getMonthlyReport(); assert.equal(feb.days, 28); assert.equal(feb.rent, sim.getFinanceOverview().monthlyRent);
  assert.equal(feb.prepaidRentUsed, 0); assert.equal(feb.expensesPaid, feb.expenses);
  assertCash(sim); restore(sim);
});

test('calendar progression includes February 29 and uses the leap-year interest day count', () => {
  const sim = new CafeSimulation(); sim.setOwnerDraw(0); advanceTo(sim, '2028-02-01');
  const balance = sim.state.loan.balance, carry = sim.state.loan.interestCarry;
  advanceTo(sim, '2028-02-29'); closeRest(sim);
  const month = sim.getMonthlyReport(); assert.equal(month.days, 29);
  assert.equal(month.interestAccrued, Math.floor(balance * 0.04 * 29 / 366 + carry + 1e-8));
  assert.equal(sim.nextDay().ok, true); assert.equal(sim.state.date, '2028-03-01'); assertCash(sim); restore(sim);
});

test('unpaid expenses, unpaid interest and principal arrears stay distinct without duplicating principal', () => {
  const sim = new CafeSimulation(); sim.setOwnerDraw(1000000); advanceTo(sim, '2027-02-01');
  assert.equal(sim.state.cash, 0); const principal = sim.state.loan.balance;
  advanceTo(sim, '2027-02-28'); closeRest(sim);
  assert.equal(sim.state.loan.balance, principal, 'missed principal remains inside the original balance');
  assert.ok(sim.state.loan.principalArrears > 0); assert.ok(sim.state.loan.interestDue > 0); assert.ok(sim.state.debt > 0);
  const f = sim.getFinanceOverview(); assert.equal(f.loanTotalDue, principal + sim.state.loan.interestDue);
  assert.equal(sim.getMonthlyReport().ownerDraw, 0); assert.equal(sim.getMonthlyReport().ownerDrawShortfall, 1000000);
  assertCash(sim); restore(sim);
});

test('extra repayment pays accrued interest first and the last payment clears the rounded balance', () => {
  const total = quoteOpening().totalCost, sim = new CafeSimulation(null, { ownCapital: total - 100000 });
  closeRest(sim); const interest = sim.state.loan.interestDue, cash = sim.state.cash;
  const r = sim.repayLoan(99000); assert.equal(r.ok, true); assert.equal(r.interest, interest); assert.equal(r.principal, 99000 - interest);
  assert.equal(sim.state.cash, cash - 99000); assert.equal(sim.state.loan.balance, 1000 + interest);
  advanceTo(sim, '2027-01-31'); closeRest(sim);
  assert.equal(sim.state.loan.balance, 0); assert.equal(sim.state.loan.interestDue, 0); assert.equal(sim.state.loan.principalArrears, 0);
  assert.equal(sim.state.loan.totalPrincipalPaid, 100000); assertCash(sim); restore(sim);
});

test('month-end reports include after-hours purchases, practice and extra loan repayments', () => {
  const sim = new CafeSimulation(); advanceTo(sim, '2027-01-30');
  sim.placeOrder({ beans: 1, milk: 1 }, 'emergency'); closeRest(sim); sim.nextDay(); closeRest(sim);
  assert.equal(sim.practice('coffee').ok, true); assert.equal(sim.repayLoan(10000).ok, true);
  const report = sim.getMonthlyReport();
  assert.equal(report.inventoryValue, totalStockValue(sim)); assert.equal(report.loanBalance, sim.state.loan.balance);
  assert.equal(report.closingCash, sim.state.cash); assert.equal(report.payables, sim.state.debt);
  sim.nextDay(); assert.equal(sim.getMonthlyReport('2027-01').closingCash, report.closingCash); restore(sim);
});

test('one monthly contract prepays whole packs and fresh items arrive only in staged lots', () => {
  const sim = new CafeSimulation(), start = sim.state.cash, oldMilk = sim.state.inventory.milk;
  const q = sim.quoteOrder({ beans: 2, milk: 15 }); assert.equal(q.ok, true);
  assert.equal(q.quantities.beans, INGREDIENTS.beans.pack * 2); assert.equal(q.deliveries.filter(d => d.ingredientId === 'milk').length, 15);
  assert.equal(sim.placeOrder({ beans: 2, milk: 15 }).ok, true);
  assert.equal(sim.state.cash, start - q.totalCost); assert.equal(sim.state.assets.prepaidProcurement, q.ingredientsCost);
  assert.equal(sim.state.inventory.milk, oldMilk); assert.equal(sim.state.pendingDelivery.milk, 90);
  let before = sim.serialize(); assert.equal(sim.placeOrder({ bread: 1 }).ok, false); assert.equal(sim.serialize(), before);
  closeRest(sim); sim.nextDay();
  assert.equal(sim.state.inventory.milk, oldMilk + 6); assert.equal(sim.state.pendingDelivery.milk, 84);
  assert.equal(sim.state.inventory.beans, quoteOpening().openingStock.beans + 54);
  assert.equal(sim.state.purchaseSpent, q.totalCost, 'monthly budget does not reset every morning');
  assert.equal(sim.state.totals.ingredientCost, 0, 'delivery itself is not consumption');
  assert.equal(sim.state.assets.prepaidProcurement, 84 * INGREDIENTS.milk.cost); assertCash(sim); restore(sim);
});

test('an emergency order has a two-game-hour lead time, landed material premium and separate shipping', () => {
  const sim = new CafeSimulation(); sim.openDay(); const quantity = sim.state.inventory.greens, cash = sim.state.cash;
  const q = sim.quoteOrder({ greens: 1 }, 'emergency'); assert.equal(q.ok, true); assert.equal(q.shipping, 1500);
  assert.equal(q.ingredientsCost, INGREDIENTS.greens.pack * Math.ceil(INGREDIENTS.greens.cost * 1.15));
  assert.equal(sim.placeOrder({ greens: 1 }, 'emergency').ok, true); assert.equal(sim.state.cash, cash - q.totalCost);
  sim.requestClosing(); sim.tick(199); assert.equal(sim.state.inventory.greens, quantity);
  sim.tick(1); assert.equal(sim.state.inventory.greens, quantity + INGREDIENTS.greens.pack); assert.equal(sim.state.pendingDelivery.greens, 0);
  assert.equal(sim.state.totals.shipping, 1500); assert.equal(sim.state.totals.ingredientCost, 0);
  assert.equal(sim.state.stockLots.find(l => l.source === 'emergency').unitCost, Math.ceil(INGREDIENTS.greens.cost * 1.15));
  sim.closeDay(); assertCash(sim); restore(sim);
});

test('an after-hours emergency delivery waits until next morning', () => {
  const sim = new CafeSimulation(); closeRest(sim); const beans = sim.state.inventory.beans;
  assert.equal(sim.placeOrder({ beans: 1 }, 'emergency').ok, true); assert.equal(sim.state.inventory.beans, beans);
  assert.equal(sim.state.deliveries[0].date, '2027-01-02'); sim.nextDay(); assert.equal(sim.state.inventory.beans, beans + 27); restore(sim);
});

test('FEFO consumption uses the earlier lot and expiry records acquisition cost once', () => {
  const sim = new CafeSimulation(); closeRest(sim); sim.placeOrder({ milk: 1 }, 'emergency'); sim.nextDay(); closeRest(sim);
  const initialLot = sim.state.stockLots.find(l => l.ingredientId === 'milk' && l.source === 'opening');
  const emergencyLot = sim.state.stockLots.find(l => l.ingredientId === 'milk' && l.source === 'emergency');
  const original = initialLot.quantity, late = emergencyLot.quantity;
  const before = sim.state.totals.ingredientCost;
  assert.equal(sim.practice('coffee').ok, true);
  assert.equal(initialLot.quantity, original - 2); assert.equal(emergencyLot.quantity, late);
  assert.equal(sim.state.totals.ingredientCost - before, 3 * INGREDIENTS.beans.cost + 2 * INGREDIENTS.milk.cost);
  advanceTo(sim, '2027-01-04');
  assert.ok(!sim.state.stockLots.some(l => l.id === initialLot.id)); assert.ok(sim.state.stockLots.some(l => l.id === emergencyLot.id));
  assert.ok(sim.state.totals.wasteCost >= (original - 2) * INGREDIENTS.milk.cost); assertCash(sim); restore(sim);
});

test('invalid cart keys, fractional packs, budget overflow and impossible single-delivery capacity are atomic', () => {
  const sim = new CafeSimulation(null, { ownCapital: 10000000 }); sim.setBudget(10000000);
  for (const cart of [{ constructor: 1 }, JSON.parse('{"__proto__":2}'), { beans: -1 }, { beans: 0.5 }, { beans: Infinity }, { beans: 1001 }, {}, { milk: 300 }]) {
    const before = sim.serialize(); assert.equal(sim.placeOrder(cart, 'emergency').ok, false); assert.equal(sim.serialize(), before);
  }
  sim.setBudget(0); const before = sim.serialize(); assert.equal(sim.placeOrder({ beans: 1 }).ok, false); assert.equal(sim.serialize(), before);
});

test('storage overflow from competing deliveries is written off without creating stock or refund money', () => {
  const sim = new CafeSimulation(); sim.openDay(); sim.requestClosing();
  assert.equal(sim.placeOrder({ milk: 100 }, 'emergency').ok, true); assert.equal(sim.placeOrder({ milk: 100 }, 'emergency').ok, true);
  sim.tick(200); const overview = sim.getProcurementOverview();
  assert.ok(overview.storage.cold.used <= overview.storage.cold.capacity + 1e-8); assert.ok(sim.state.totals.wasteCost > 0);
  assert.equal(sim.state.assets.prepaidProcurement, 0); sim.closeDay(); assertCash(sim); restore(sim);
});

test('quality improves price acceptance, while extreme price rises reduce demand', () => {
  const sim = new CafeSimulation(); const initial = sim.getMenuDetails('coffee');
  sim.setMenuPrice('coffee', 1100); const high = sim.getMenuDetails('coffee'); assert.ok(high.acceptance < initial.acceptance);
  closeRest(sim); for (let i = 0; i < 4; i++) assert.equal(sim.practice('coffee').ok, true);
  const practiced = sim.getMenuDetails('coffee'); assert.ok(practiced.quality > high.quality); assert.ok(practiced.acceptance > high.acceptance);
  assert.ok(practiced.acceptance < initial.acceptance, 'practice does not make unlimited pricing acceptable');
  assert.equal(sim.practice('coffee').ok, false); assert.equal(sim.state.afterHoursMinutes, 0); restore(sim);
});

test('practice and development consume stock, time and cash; closed-night time resets only on next day', () => {
  const sim = new CafeSimulation(); assert.equal(sim.practice('service').ok, false); closeRest(sim);
  const cash = sim.state.cash, beans = sim.state.inventory.beans, ingredient = sim.state.totals.ingredientCost;
  assert.equal(sim.developMenu('coffee').ok, true); assert.equal(sim.state.cash, cash - menuFor('coffee').developmentCost);
  assert.equal(sim.state.inventory.beans, beans - 2); assert.equal(sim.state.totals.ingredientCost, ingredient + 2 * INGREDIENTS.beans.cost);
  assert.equal(sim.state.totals.research, menuFor('coffee').developmentCost); assert.equal(sim.state.afterHoursMinutes, 60);
  assert.equal(sim.practice('service').ok, true); assert.equal(sim.postSNS().ok, true); assert.equal(sim.state.afterHoursMinutes, 15);
  const before = sim.serialize(); assert.equal(sim.developMenu('coffee').ok, false); assert.equal(sim.serialize(), before);
  sim.nextDay(); assert.equal(sim.state.afterHoursMinutes, 120); assert.equal(sim.practice('service').ok, false); assertCash(sim); restore(sim);
});

test('a locked menu needs two material-consuming development sessions before sale', () => {
  const sim = new CafeSimulation(); assert.equal(sim.state.menu.matcha.unlocked, false);
  assert.equal(sim.setMenuEnabled('matcha', true).ok, false); sim.placeOrder({ matcha: 1, milk: 1 }); closeRest(sim); sim.nextDay(); closeRest(sim);
  const before = sim.state.inventory.matcha;
  assert.equal(sim.developMenu('matcha').ok, true); assert.equal(sim.state.menu.matcha.development, 50); assert.equal(sim.state.menu.matcha.unlocked, false);
  assert.equal(sim.developMenu('matcha').ok, true); assert.equal(sim.state.menu.matcha.unlocked, true); assert.equal(sim.state.menu.matcha.enabled, true);
  assert.equal(sim.state.inventory.matcha, before - 4); assert.equal(sim.state.afterHoursMinutes, 0); assertCash(sim); restore(sim);
});

test('free SNS posts have diminishing recognition and share the same finite evening time', () => {
  const sim = new CafeSimulation(); closeRest(sim); const cash = sim.state.cash;
  const a = sim.postSNS(), b = sim.postSNS(); assert.equal(a.ok, true); assert.ok(b.awarenessGain < a.awarenessGain);
  for (let i = 0; i < 6; i++) assert.equal(sim.postSNS().ok, true);
  const before = sim.serialize(); assert.equal(sim.postSNS().ok, false); assert.equal(sim.serialize(), before);
  assert.equal(sim.state.cash, cash); assert.equal(sim.state.afterHoursMinutes, 0); assert.ok(sim.state.marketing.followers > 35); restore(sim);
});

test('paid advertising spends cash only on trading days and cannot create guaranteed sales', () => {
  const sim = new CafeSimulation(); sim.setAdBudget(20000); const start = sim.state.cash;
  closeRest(sim); assert.equal(sim.state.cash, start); assert.equal(sim.state.marketing.monthSpent, 0); sim.nextDay();
  for (const m of MENU) if (sim.state.menu[m.id].unlocked) sim.setMenuEnabled(m.id, false);
  sim.simulateDay(); assert.equal(sim.state.totals.advertising, 20000); assert.equal(sim.state.totals.revenue, 0);
  assert.ok(sim.state.marketing.reach > 0); assert.ok(sim.state.marketing.inquiries > 0);
  for (let i = 0; i < 15; i++) { sim.nextDay(); sim.simulateDay(); }
  assert.equal(sim.state.marketing.monthSpent, 300000); assert.equal(sim.state.totals.advertising, 0); assertCash(sim); restore(sim);
});

test('location drives demand while floor area changes physical capacity, and prices can deter visits', () => {
  const small = new CafeSimulation(), large = new CafeSimulation(null, { sizeId: 'large' }), city = new CafeSimulation(null, { locationId: 'city' });
  assert.equal(small.getDemandForecast().potential, large.getDemandForecast().potential);
  assert.ok(large.getDemandForecast().capacity > small.getDemandForecast().capacity); assert.ok(city.getDemandForecast().potential > small.getDemandForecast().potential);
  const expected = city.getDemandForecast().expected;
  for (const m of MENU) city.setMenuPrice(m.id, 5000);
  assert.ok(city.getDemandForecast().expected < expected / 3);
});

test('admitted parties never overlap tables or exceed the shop seat count', () => {
  const sim = new CafeSimulation(null, { locationId: 'city' }); sim.openDay();
  for (let i = 0; i < 900; i++) {
    sim.tick(1); if (i % 4 === 0) sim._autoOwnerStep();
    const seated = sim.state.customers.filter(c => c.status !== 'leaving');
    assert.equal(new Set(seated.map(c => c.table)).size, seated.length);
    assert.ok(seated.reduce((sum, c) => sum + c.quantity, 0) <= SHOP_SIZES.small.seats);
  }
  sim.closeDay(); assert.ok(sim.state.totals.lostFull > 0); assertCash(sim); restore(sim);
});

test('auto service uses the real cooking/checkout engine and records losses and ingredient cost', () => {
  const sim = new CafeSimulation(), start = performance.now();
  const result = sim.simulateDay(); assert.equal(result.ok, true); assert.equal(sim.state.phase, 'closed');
  assert.ok(sim.state.totals.revenue > 0); assert.ok(sim.state.totals.ingredientCost > 0); assert.ok(sim.state.totals.paid > 0);
  assert.ok(sim.state.totals.lost > 0); assert.equal(sim.state.totals.paid, sim.state.totals.ratingCount);
  const sales = MENU.reduce((sum, m) => sum + sim.state.menu[m.id].salesCount * sim.state.menu[m.id].price, 0);
  assert.equal(sim.state.totals.revenue, sales); assert.equal(sim.state.loan.totalPrincipalPaid, 0);
  assert.ok(performance.now() - start < 5000); assertCash(sim); restore(sim);
});

test('staff have counted shifts, hourly wages, actual actions and no wages on a rest day', () => {
  const sim = new CafeSimulation(); assert.equal(sim.hireStaff('hall', 4).ok, true); assert.equal(sim.hireStaff('kitchen', 6).ok, true);
  assert.equal(sim.hireStaff('hall').ok, false); const c = firstOrder(sim);
  assert.equal(sim.setStaffHours('hall', 8).ok, false); assert.equal(sim.dismissStaff('hall').ok, false);
  assert.equal(sim.state.staff.shift.hall, 1); assert.equal(sim.state.staff.shiftHours.kitchen, 6);
  for (let i = 0; i < 170; i++) sim.tick(1);
  assert.ok(sim.state.staff.lastActions.kitchen.some(a => a.kind === 'cook'));
  assert.ok(sim.state.staff.lastActions.hall.some(a => a.kind === 'serve' || a.kind === 'checkout'));
  assert.equal(sim.state.totals.paid, c.quantity);
  sim.closeDay();
  const expected = Math.round(4 * LOCATIONS.residential.hourlyWage.hall * 1.12) + Math.round(6 * LOCATIONS.residential.hourlyWage.kitchen * 1.12);
  assert.equal(sim.state.totals.wages, expected); assert.equal(sim.state.totals.expensesPaid, STAFF_ROLES.hall.hiringFee + STAFF_ROLES.kitchen.hiringFee);
  sim.nextDay(); closeRest(sim); assert.equal(sim.state.totals.wages, 0); assertCash(sim); restore(sim);
});

test('staff stop working when their committed shift ends', () => {
  const sim = new CafeSimulation(); sim.hireStaff('hall', 4); sim.openDay();
  assert.equal(sim._activeStaff('hall'), 1); sim.tick(4 * 60 / MINUTES_PER_SECOND);
  assert.equal(sim._activeStaff('hall'), 0); sim.closeDay(); restore(sim);
});

test('expansion and equipment purchase use quoted cash, assets and unchanged original loan terms', () => {
  const sim = new CafeSimulation(null, { ownCapital: 20000000 }), loan = { ...sim.state.loan };
  const q = sim.getExpansionQuote('medium'), cash = sim.state.cash, originalFixed = sim.getFinanceOverview().monthlyRent;
  assert.equal(sim.expandShop('medium').ok, true); assert.equal(sim.state.cash, cash - q.cost); assert.equal(sim.getFinanceOverview().monthlyRent, q.monthlyRent);
  assert.ok(q.monthlyRent > originalFixed); assert.equal(sim.state.totals.capitalSpending, q.fitout + q.furniture); assert.equal(sim.state.totals.depositAdded, q.deposit);
  const upgrade = sim.getUpgradeQuote('coffee', 'premium'), before = sim.state.cash, duration = sim.getCookingDuration('coffee');
  assert.equal(sim.upgradeEquipment('coffee', 'premium').ok, true); assert.equal(sim.state.cash, before - upgrade.cost);
  assert.ok(sim.getCookingDuration('coffee') < duration); assert.deepEqual(sim.state.loan, loan);
  const oldCapacity = sim.getProcurementOverview().storage.cold.capacity; sim.upgradeEquipment('refrigeration', 'premium');
  assert.ok(sim.getProcurementOverview().storage.cold.capacity > oldCapacity); assertCash(sim); restore(sim);
});

test('washing equipment changes repeated table-cleaning throughput', () => {
  const sim = new CafeSimulation(null, { ownCapital: 10000000 }); sim.openDay(); sim.state.dirtyTables = [1, 3];
  assert.equal(sim.cleanTable(1).ok, true); assert.equal(sim.cleanTable(3).ok, false); sim.tick(6); assert.equal(sim.cleanTable(3).ok, true);
  sim.closeDay(); sim.upgradeEquipment('washing', 'premium'); sim.nextDay(); sim.openDay(); sim.state.dirtyTables = [1, 3];
  assert.equal(sim.cleanTable(1).ok, true); sim.tick(2.1); assert.equal(sim.cleanTable(3).ok, true); sim.closeDay(); restore(sim);
});

test('saved operations resume deterministically with pending cooking, customers and deliveries', () => {
  const sim = new CafeSimulation(); sim.placeOrder({ milk: 6, beans: 2 }); const c = firstOrder(sim, 5); sim.startCooking(c.menuId); sim.tick(1);
  const copy = restore(sim); sim.tick(12.75); copy.tick(12.75); assert.deepEqual(copy.state, sim.state);
  for (const current of [sim, copy]) { current.collectDish(menuFor(c.menuId).station); current.serve(c.id); current.tick(100); current.closeDay(); current.nextDay(); }
  assert.deepEqual(copy.state, sim.state); restore(sim);
});

test('strict v4 saves reject old versions, forged accounting, corrupt lots and invalid state ranges', () => {
  const sim = new CafeSimulation(); sim.simulateDay(); sim.placeOrder({ beans: 1 });
  assert.throws(() => new CafeSimulation({ version: 2, state: sim.state }), /v4/);
  assert.throws(() => new CafeSimulation('not json'));
  const changes = [s => s.cash++, s => s.inventory.beans++, s => s.assets.prepaidProcurement++, s => s.loan.balance++,
    s => s.loan.principalArrears = s.loan.balance + 1, s => s.staff.hired.hall = 3,
    s => s.menu.matcha.enabled = true, s => s.skills.coffee = 101, s => s.afterHoursMinutes = 121,
    s => s.stockLots[0].unitCost++, s => s.deliveries[0].quantity++, s => s.date = '2027-02-30',
    s => s.months['2027-01'].revenue++, s => s.history[0].operatingProfit++, s => s.purchaseBudget = 1];
  for (const mutate of changes) { const save = JSON.parse(sim.serialize()); mutate(save.state); assert.throws(() => new CafeSimulation(save)); }
  restore(sim);
});

test('a month of rest days, actual service, procurement, staffing, practice and marketing remains balanced', () => {
  const sim = new CafeSimulation(); sim.setOwnerDraw(100000); sim.setAdBudget(500); sim.hireStaff('hall', 4);
  assert.equal(sim.placeOrder(sim.suggestMonthlyOrder()).ok, true);
  for (let day = 1; day <= 35; day++) {
    if (day % 7 === 0) sim.restDay(); else sim.simulateDay();
    sim.postSNS(); sim.practice('service'); assertCash(sim); restore(sim);
    if (day < 35) { sim.nextDay(); if (!sim.getProcurementOverview().regularOrdered) { sim.setBudget(250000); sim.placeOrder(sim.suggestMonthlyOrder()); } }
  }
  assert.equal(sim.state.date, '2027-02-04'); assert.ok(sim.getMonthlyReport('2027-01').paid > 0);
  assert.equal(sim.getMonthlyReport('2027-01').days, 31); assert.equal(sim.state.lifetime.regularOrders, 2);
});
