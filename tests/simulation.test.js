import test from 'node:test';
import assert from 'node:assert/strict';
import { CafeSimulation, INGREDIENTS, MENU, DAILY_EXPENSE, CLOSE_MINUTE, SHOP_SIZES, STAFF_ROLES, SAVE_VERSION, quoteOpening } from '../src/simulation.js';

const SMALL_RENT = SHOP_SIZES.small.dailyExpense;
const menuFor = (id) => MENU.find((item) => item.id === id);

function firstOrder(sim) {
  assert.equal(sim.openDay().ok, true);
  assert.equal(sim.state.customers[0].status, 'arriving');
  sim.tick(5);
  const customer = sim.state.customers[0];
  assert.equal(customer.status, 'waiting');
  assert.ok(customer.waitRemaining >= (sim.state.day === 1 ? 150 : 130));
  assert.equal(sim.takeOrder(customer.id).ok, true);
  return customer;
}

function cookAndServe(sim, customer) {
  const menu = menuFor(customer.menuId);
  assert.equal(sim.startCooking(menu.id).ok, true);
  sim.tick(menu.duration);
  assert.equal(sim.collectDish(menu.station).ok, true);
  assert.equal(sim.serve(customer.id).ok, true);
}

function finishMeal(sim, customer) {
  sim.tick(customer.eatRemaining + 0.25);
  assert.equal(customer.status, 'paying');
  const receipt = sim.checkout(customer.id);
  assert.equal(receipt.ok, true);
  return receipt;
}

test('two-day service, profit, purchase, and next-morning delivery form one cash-consistent loop', () => {
  const sim = new CafeSimulation();
  const initialCash = sim.state.cash;
  const initialBeans = sim.state.inventory.beans;
  const c = firstOrder(sim);
  assert.equal(c.menuId, 'coffee');
  assert.equal(sim.requestClosing().ok, true);
  cookAndServe(sim, c);
  assert.equal(sim.state.cash, initialCash, 'serving must not credit cash');
  assert.equal(sim.state.inventory.beans, initialBeans - 1);
  const receipt = finishMeal(sim, c);
  assert.equal(sim.state.cash, initialCash + receipt.amount);
  assert.equal(sim.state.totals.paid, 1);
  assert.ok(sim.state.dirtyTables.includes(c.table));
  assert.equal(sim.cleanTable(c.table).ok, true);
  const close = sim.closeDay();
  assert.equal(close.ok, true);
  assert.equal(close.summary.operatingProfit, receipt.amount - INGREDIENTS.beans.cost - SMALL_RENT);
  assert.equal(sim.state.cash, initialCash + receipt.amount - SMALL_RENT - 1036);
  assert.equal(sim.setBudget(2000).ok, true);
  const purchase = sim.placeOrder({ beans: 2, milk: 1 });
  assert.equal(purchase.ok, true);
  const expectedCost = 2 * INGREDIENTS.beans.pack * INGREDIENTS.beans.cost + INGREDIENTS.milk.pack * INGREDIENTS.milk.cost;
  assert.equal(purchase.total, expectedCost);
  assert.equal(sim.state.cash, initialCash + receipt.amount - SMALL_RENT - 1036 - expectedCost);
  assert.equal(sim.state.inventory.beans, initialBeans - 1, 'paid purchases do not arrive before morning');
  assert.equal(sim.state.pendingDelivery.beans, 20);
  assert.equal(sim.state.history[0].procurement, expectedCost);
  assert.equal(sim.state.history[0].operatingProfit, close.summary.operatingProfit, 'buying stock is separate from consuming it');
  const cashAtMorning = sim.state.cash;
  const next = sim.nextDay();
  assert.equal(next.ok, true);
  assert.equal(sim.state.day, 2);
  assert.equal(sim.state.phase, 'prep');
  assert.equal(sim.state.cash, cashAtMorning, 'delivery must not charge twice');
  assert.equal(sim.state.inventory.beans, initialBeans - 1 + 20);
  assert.equal(sim.state.pendingDelivery.beans, 0);
  assert.equal(sim.state.lastDelivery.beans, 20);
  assert.equal(sim.state.totals.startCash, cashAtMorning);
  assert.equal(sim.state.purchaseSpent, 0);
  const c2 = firstOrder(sim);
  sim.requestClosing();
  cookAndServe(sim, c2);
  const receipt2 = finishMeal(sim, c2);
  sim.closeDay();
  assert.equal(sim.state.cash, cashAtMorning + receipt2.amount - SMALL_RENT - 1035);
  assert.equal(sim.state.history.length, 2);
});

test('a checkout, settlement, or next day cannot be applied twice', () => {
  const sim = new CafeSimulation();
  const c = firstOrder(sim);
  sim.requestClosing();
  cookAndServe(sim, c);
  finishMeal(sim, c);
  let snapshot = sim.serialize();
  assert.equal(sim.checkout(c.id).ok, false);
  assert.equal(sim.serialize(), snapshot);
  sim.closeDay();
  snapshot = sim.serialize();
  assert.equal(sim.closeDay().ok, false);
  assert.equal(sim.serialize(), snapshot);
  sim.nextDay();
  snapshot = sim.serialize();
  assert.equal(sim.nextDay().ok, false);
  assert.equal(sim.serialize(), snapshot);
});

test('recipe failures, equipment conflicts, wrong dishes, and full trays are atomic', () => {
  const sim = new CafeSimulation();
  const c = firstOrder(sim);
  const before = sim.serialize();
  assert.equal(sim.startCooking('not-a-menu').ok, false);
  assert.equal(sim.serialize(), before);
  assert.equal(sim.startCooking('toast').ok, true);
  let snapshot = sim.serialize();
  assert.equal(sim.startCooking('cake').ok, false);
  assert.equal(sim.serialize(), snapshot);
  assert.equal(sim.startCooking('coffee').ok, true, 'different equipment runs simultaneously');
  sim.tick(7);
  assert.equal(sim.collectDish('kitchen').ok, true);
  snapshot = sim.serialize();
  assert.equal(sim.serve(c.id).ok, false);
  assert.equal(sim.collectDish('coffee').ok, false);
  assert.equal(sim.serialize(), snapshot);
  assert.equal(sim.discardHand().ok, true);
  assert.equal(sim.collectDish('coffee').ok, true);
  assert.equal(sim.serve(c.id).ok, true);
  assert.equal(sim.state.totals.waste, 1);
  while (sim.availableServings('cake') > 0) {
    sim.startCooking('cake');
    sim.tick(4);
    sim.collectDish('kitchen');
    sim.discardHand();
  }
  snapshot = sim.serialize();
  assert.equal(sim.startCooking('cake').ok, false);
  assert.equal(sim.serialize(), snapshot);
  assert.equal(sim.state.inventory.cake, 0);
});

test('dirty tables block arrivals until cleaning, and occupied tables cannot be cleaned', () => {
  const sim = new CafeSimulation();
  const c = firstOrder(sim);
  cookAndServe(sim, c);
  finishMeal(sim, c);
  assert.ok(sim.state.dirtyTables.includes(1));
  sim.tick(65);
  assert.ok(sim.state.customers.every((guest) => guest.status === 'leaving' || guest.table !== 1));
  assert.equal(sim.cleanTable(1).ok, true);
  sim.tick(65);
  assert.ok(sim.state.customers.some((guest) => guest.status !== 'leaving' && guest.table === 1));
  assert.equal(sim.cleanTable(1).ok, false);
});

test('18:00 stops new arrivals but allows pending service to finish', () => {
  const sim = new CafeSimulation();
  firstOrder(sim);
  const tick = sim.tick(450);
  assert.equal(sim.state.phase, 'closing');
  assert.equal(sim.state.minute, CLOSE_MINUTE);
  assert.equal(tick.events.filter((event) => event.type === 'closing').length, 1);
  const admitted = sim.state.guestsSpawned;
  sim.tick(60);
  assert.equal(sim.state.guestsSpawned, admitted);
  assert.equal(sim.state.phase, 'closing');
  assert.equal(sim.closeDay().ok, true);
});

test('customer patience ends an unserved visit without revenue and records a reputation cost', () => {
  const sim = new CafeSimulation();
  const c = firstOrder(sim);
  sim.requestClosing();
  const cash = sim.state.cash;
  const reputation = sim.state.reputation;
  sim.tick(c.waitRemaining + 5);
  assert.equal(sim.state.customers.length, 0);
  assert.equal(sim.state.totals.lost, 1);
  assert.equal(sim.state.totals.revenue, 0);
  assert.equal(sim.state.cash, cash);
  assert.ok(sim.state.reputation < reputation);
  assert.ok(sim.state.dirtyTables.includes(c.table));
});

test('all cart failures leave cash, budget, and deliveries unchanged', () => {
  const sim = new CafeSimulation();
  assert.equal(sim.setBudget(500).ok, true);
  for (const cart of [{ beans: -1 }, { beans: 1.5 }, { beans: NaN }, { unknown: 1 }, { constructor: 1 }, JSON.parse('{"__proto__":1}'), { beans: 1000 }, { beans: 2 }, {}, null]) {
    const before = sim.serialize();
    assert.equal(sim.placeOrder(cart).ok, false);
    assert.equal(sim.serialize(), before);
  }
  assert.equal(sim.placeOrder({ beans: 1 }).ok, true);
  const before = sim.serialize();
  assert.equal(sim.setBudget(400).ok, false, 'budget cannot be lowered below already committed spending');
  assert.equal(sim.setBudget(sim.state.cash + 1000).ok, false);
  assert.equal(sim.serialize(), before);
});

test('saving and resuming retain the same deterministic active shift and completed orders', () => {
  const a = new CafeSimulation();
  const c = firstOrder(a);
  a.startCooking(c.menuId);
  a.tick(2.5);
  const b = new CafeSimulation(a.serialize());
  assert.deepEqual(b.state, a.state);
  a.tick(90);
  b.tick(90);
  assert.deepEqual(b.state, a.state);
  a.requestClosing();
  a.closeDay();
  a.placeOrder({ beans: 2 });
  const restored = new CafeSimulation(JSON.parse(a.serialize()));
  assert.deepEqual(restored.state, a.state);
  restored.nextDay();
  a.nextDay();
  assert.deepEqual(restored.state, a.state);
});

test('malformed saves reject negative inventory, NaN, impossible jobs, and duplicate active tables', () => {
  const sim = new CafeSimulation();
  const c = firstOrder(sim);
  const mutate = (fn) => {
    const saved = JSON.parse(sim.serialize());
    fn(saved.state);
    assert.throws(() => new CafeSimulation(saved));
  };
  mutate((s) => { s.cash = -1; });
  mutate((s) => { s.inventory.beans = -1; });
  mutate((s) => { s.reputation = NaN; });
  mutate((s) => { s.customers.push({ ...s.customers[0], id: 'c99' }); });
  mutate((s) => { s.jobs.coffee = { menuId: 'toast', total: 7, remaining: 0, ready: true }; });
  mutate((s) => { s.customers[0].waitRemaining = s.customers[0].waitTotal + 100; });
  assert.throws(() => new CafeSimulation('{broken'));
  assert.throws(() => new CafeSimulation({ version: 999, state: sim.state }));
  assert.equal(c.status, 'ordered');
});

test('insufficient expense cash is an explicit payable, and receipts repay it without negative cash', () => {
  const saved = JSON.parse(new CafeSimulation().serialize());
  saved.state.cash = 100;
  saved.state.purchaseBudget = 100;
  saved.state.totals.startCash = 100;
  const sim = new CafeSimulation(saved);
  sim.openDay();
  sim.requestClosing();
  sim.closeDay();
  assert.equal(sim.state.cash, 0);
  assert.equal(sim.state.debt, SMALL_RENT - 100);
  assert.equal(sim.getSummary().expenses, SMALL_RENT);
  assert.equal(new CafeSimulation(sim.serialize()).state.debt, 600);
  sim.nextDay();
  const c = firstOrder(sim);
  sim.requestClosing();
  cookAndServe(sim, c);
  const receipt = finishMeal(sim, c);
  assert.equal(sim.state.cash, Math.max(0, receipt.amount - 600));
  assert.equal(sim.state.debt, Math.max(0, 600 - receipt.amount));
  assert.equal(sim.state.totals.debtPaid, Math.min(600, receipt.amount));
  assertRoundTrip(sim);
});

test('prep and closed states do not advance timers; invalid elapsed values leave simulation intact', () => {
  const sim = new CafeSimulation();
  const before = sim.serialize();
  sim.tick(60);
  assert.equal(sim.serialize(), before);
  for (const value of [NaN, Infinity, -1, '3', 3601]) {
    assert.equal(sim.tick(value).ok, false);
    assert.equal(sim.serialize(), before);
  }
  sim.openDay();
  sim.closeDay();
  const closed = sim.serialize();
  sim.tick(60);
  assert.equal(sim.serialize(), closed);
});

test('a depleted business reports the exact minimum restock need and recognizes useful deliveries', () => {
  const saved = JSON.parse(new CafeSimulation().serialize());
  for (const id of Object.keys(INGREDIENTS)) saved.state.inventory[id] = 0;
  saved.state.cash = 0;
  saved.state.purchaseBudget = 0;
  saved.state.totals.startCash = 0;
  const sim = new CafeSimulation(saved);
  assert.equal(sim.getRecoveryStatus().stranded, true);
  assert.equal(sim.getRecoveryStatus().minimumRestockCost, 450);
  saved.state.cash = saved.state.totals.startCash = saved.state.purchaseBudget = 450;
  const funded = new CafeSimulation(saved);
  assert.equal(funded.getRecoveryStatus().canContinue, true);
  assert.equal(funded.placeOrder({ beans: 1 }).ok, true);
  assert.equal(funded.getRecoveryStatus().canSellNow, false);
  assert.equal(funded.getRecoveryStatus().canSellTomorrow, true);
  assert.equal(funded.getRecoveryStatus().stranded, false);
  assert.equal(new CafeSimulation(funded.serialize()).getRecoveryStatus().stranded, false);
});

test('imported history cannot inject UI markup and accounting/counter types stay consistent', () => {
  const sim = new CafeSimulation();
  sim.openDay();
  sim.closeDay();
  const malformedHistory = JSON.parse(sim.serialize());
  malformedHistory.state.history[0].paid = '<img src=x onerror=alert(1)>';
  assert.throws(() => new CafeSimulation(malformedHistory));
  const malformedTotals = JSON.parse(sim.serialize());
  malformedTotals.state.totals.served = 1.5;
  assert.throws(() => new CafeSimulation(malformedTotals));
  const malformedCash = JSON.parse(sim.serialize());
  malformedCash.state.cash += 100;
  assert.throws(() => new CafeSimulation(malformedCash));
});

function fundedGame(amount, sizeId = 'small') {
  const saved = JSON.parse(new CafeSimulation(null, { sizeId }).serialize());
  saved.state.cash = saved.state.totals.startCash = amount;
  saved.state.purchaseBudget = Math.min(amount, 5000);
  return new CafeSimulation(saved);
}

function assertRoundTrip(sim) {
  assert.deepEqual(new CafeSimulation(sim.serialize()).state, sim.state);
}

test('each new opening purchases equipment and fitout with own investment plus the quoted loan', () => {
  for (const [sizeId, expectedPrincipal] of [['small', 36000], ['medium', 66000], ['large', 102000]]) {
    const quote = quoteOpening(sizeId);
    const sim = new CafeSimulation(null, { sizeId });
    assert.equal(quote.loanPrincipal, expectedPrincipal);
    assert.equal(quote.equipmentCost + quote.fitoutCost, quote.totalCost);
    assert.equal(quote.loanPrincipal + quote.investment, quote.totalCost);
    assert.equal(quote.investment + quote.workingCash, quote.ownCapital);
    assert.equal(sim.state.cash, 18000);
    assert.equal(sim.state.loan.balance, expectedPrincipal);
    assert.equal(sim.state.shop.sizeId, sizeId);
    assert.equal(sim.state.totals.revenue, 0, 'borrowed startup financing is never sales');
    sim.openDay();
    for (let i = 0; i < 8; i++) sim._spawnCustomer();
    assert.deepEqual(sim.state.customers.map(c => c.table), [...SHOP_SIZES[sizeId].tableIds]);
    assertRoundTrip(sim);
  }
  assert.throws(() => quoteOpening('constructor'));
  assert.throws(() => new CafeSimulation(null, { sizeId: 'invalid' }));
});

test('closing charges loan interest and principal once while keeping principal outside profit', () => {
  const sim = new CafeSimulation();
  assert.equal(sim.getFinanceOverview().estimatedDailyOutflow, 1736);
  sim.openDay();
  const close = sim.closeDay();
  assert.equal(close.summary.rent, 700);
  assert.equal(close.summary.interestAccrued, 36);
  assert.equal(close.summary.loanPrincipalPaid, 1000);
  assert.equal(close.summary.loanInterestPaid, 36);
  assert.equal(close.summary.loanPaid, 1036);
  assert.equal(close.summary.operatingProfit, -700);
  assert.equal(close.summary.netProfit, -736);
  assert.equal(sim.state.cash, 16264);
  assert.equal(sim.state.loan.balance, 35000);
  assert.equal(sim.state.loan.principalArrears, 0);
  const before = sim.serialize();
  assert.equal(sim.closeDay().ok, false);
  assert.equal(sim.serialize(), before);
  assertRoundTrip(sim);
  sim.nextDay();
  assert.equal(sim.getFinanceOverview().estimatedInterest, 35);
  assert.equal(sim.getFinanceOverview().estimatedDailyPayment, 1035);
});

test('partial payments preserve unpaid interest and principal separately without duplicating debt', () => {
  const sim = fundedGame(705);
  sim.openDay();
  sim.closeDay();
  assert.equal(sim.state.cash, 0);
  assert.equal(sim.state.debt, 0, 'rent was fully paid');
  assert.equal(sim.state.loan.balance, 36000);
  assert.equal(sim.state.loan.interestDue, 31);
  assert.equal(sim.state.loan.principalArrears, 1000);
  assert.equal(sim.state.loan.totalInterestPaid, 5);
  assertRoundTrip(sim);
  sim.nextDay(); sim.openDay(); sim.closeDay();
  assert.equal(sim.state.debt, 700, 'only unpaid operating bills become operating debt');
  assert.equal(sim.state.loan.balance, 36000, 'overdue scheduled principal is already inside balance');
  assert.equal(sim.state.loan.principalArrears, 2000);
  assert.equal(sim.state.loan.interestDue, 67);
  assert.equal(sim.state.loan.totalInterestAccrued, 72);
  assertRoundTrip(sim);
});

test('a partial principal payment and early repayment clear arrears before remaining principal', () => {
  const sim = fundedGame(800);
  sim.openDay(); sim.closeDay();
  assert.equal(sim.state.loan.balance, 35936);
  assert.equal(sim.state.loan.principalArrears, 936);
  assert.equal(sim.state.totals.loanPrincipalPaid, 64);
  assertRoundTrip(sim);
  sim.nextDay();
  const customer = firstOrder(sim);
  sim.requestClosing(); cookAndServe(sim, customer);
  finishMeal(sim, customer);
  sim.closeDay();
  assertRoundTrip(sim);
  const save = JSON.parse(sim.serialize());
  save.state.cash += 10000; save.state.totals.startCash += 10000;
  const funded = new CafeSimulation(save);
  const unpaidInterest = funded.state.loan.interestDue;
  const priorArrears = funded.state.loan.principalArrears;
  const balance = funded.state.loan.balance;
  assert.equal(funded.repayLoan(unpaidInterest + priorArrears + 10).ok, true);
  assert.equal(funded.state.loan.interestDue, 0);
  assert.equal(funded.state.loan.principalArrears, 0);
  assert.equal(funded.state.loan.balance, balance - priorArrears - 10);
  assertRoundTrip(funded);
});

test('full early payoff stops all future interest and repayment, and invalid payments are atomic', () => {
  const sim = fundedGame(50000);
  for (const amount of [-1, 0, 0.5, Infinity, NaN, '100', 36001, 50001]) {
    const before = sim.serialize();
    assert.equal(sim.repayLoan(amount).ok, false);
    assert.equal(sim.serialize(), before);
  }
  assert.equal(sim.repayLoan(36000).ok, true);
  assert.equal(sim.state.cash, 14000);
  assert.equal(sim.state.loan.balance, 0);
  assert.equal(sim.state.loan.totalPrincipalPaid, 36000);
  assert.equal(sim.getSummary().operatingProfit, 0);
  assert.equal(sim.getFinanceOverview().estimatedDailyPayment, 0);
  sim.openDay();
  assert.equal(sim.repayLoan(1).ok, false);
  sim.closeDay();
  assert.equal(sim.state.cash, 13300);
  assert.equal(sim.getSummary().interestAccrued, 0);
  assertRoundTrip(sim);
  sim.nextDay(); sim.openDay(); sim.closeDay();
  assert.equal(sim.state.cash, 12600);
  assert.equal(sim.getSummary().loanPaid, 0);
  assert.equal(sim.state.loan.totalInterestAccrued, 0);
  assertRoundTrip(sim);
});

test('hiring costs money immediately, respects shop capacity, and wage commitments survive dismissal', () => {
  const sim = new CafeSimulation();
  assert.equal(sim.hireStaff('hall').ok, true);
  assert.equal(sim.state.cash, 16000);
  assert.equal(sim.getSummary().hiringFees, 2000);
  const hired = sim.serialize();
  for (const role of ['hall', 'kitchen', 'constructor']) {
    assert.equal(sim.hireStaff(role).ok, false);
    assert.equal(sim.serialize(), hired);
  }
  assert.equal(sim.getFinanceOverview().dailyWages, 800);
  sim.openDay();
  assert.equal(sim.dismissStaff('hall').ok, false);
  assert.equal(sim.hireStaff('kitchen').ok, false);
  sim.closeDay();
  assert.equal(sim.getSummary().wages, 800);
  assert.equal(sim.getSummary().expenses, 3500);
  assert.equal(sim.state.cash, 13464);
  assert.equal(sim.dismissStaff('hall').ok, true);
  assert.equal(sim.getSummary().wages, 800, 'completed work cannot be unpaid by changing tomorrow roster');
  assert.equal(sim.state.history[0].wages, 800);
  assert.equal(sim.getFinanceOverview().dailyWages, 0);
  assertRoundTrip(sim);
  sim.nextDay(); sim.openDay(); sim.closeDay();
  assert.equal(sim.getSummary().wages, 0);
  const poor = fundedGame(1000);
  const before = poor.serialize();
  assert.equal(poor.hireStaff('hall').ok, false);
  assert.equal(poor.serialize(), before);
});

test('hall staff actually takes orders, checks out customers, and cleans tables on its shift', () => {
  const sim = new CafeSimulation();
  sim.hireStaff('hall'); sim.openDay(); sim.requestClosing();
  let tick = sim.tick(12);
  const customer = sim.state.customers[0];
  assert.equal(customer.status, 'ordered');
  assert.ok(tick.events.some(event => event.type === 'staffAction' && event.kind === 'order'));
  assert.equal(sim.state.staff.lastAction.kind, 'order');
  cookAndServe(sim, customer);
  const cash = sim.state.cash;
  sim.tick(customer.eatRemaining + 12);
  assert.equal(sim.state.totals.paid, 1);
  assert.ok(sim.state.cash > cash);
  sim.tick(12);
  assert.equal(sim.state.dirtyTables.length, 0);
  assert.equal(sim.state.totals.cleaned, 1);
  assert.equal(sim.state.staff.lastAction.kind, 'clean');
  assertRoundTrip(sim);
});

test('kitchen help shortens real cooking jobs and a preopening dismissal receives no wage', () => {
  const sim = new CafeSimulation();
  sim.hireStaff('kitchen'); sim.openDay();
  assert.equal(sim.getCookingDuration('latte'), 6);
  assert.equal(sim.getCookingDuration('toast'), 5.25);
  assert.equal(sim.startCooking('latte').duration, 6);
  sim.tick(5.75);
  assert.equal(sim.state.jobs.coffee.ready, false);
  sim.tick(0.25);
  assert.equal(sim.state.jobs.coffee.ready, true);
  assertRoundTrip(sim);
  sim.closeDay();
  assert.equal(sim.getSummary().wages, 1000);
  const dismissed = new CafeSimulation();
  dismissed.hireStaff('hall'); dismissed.dismissStaff('hall'); dismissed.openDay(); dismissed.closeDay();
  assert.equal(dismissed.getSummary().hiringFees, 2000);
  assert.equal(dismissed.getSummary().wages, 0);
});

test('expansion purchases only additional assets and locks old shift rent and original loan terms', () => {
  const sim = fundedGame(120000);
  sim.openDay();
  const open = sim.serialize();
  assert.equal(sim.expandShop('medium').ok, false);
  assert.equal(sim.serialize(), open);
  sim.closeDay();
  const cash = sim.state.cash;
  const loan = structuredClone(sim.state.loan);
  assert.equal(sim.expandShop('medium').cost, 30000);
  assert.equal(sim.state.cash, cash - 30000);
  assert.deepEqual(sim.state.loan, loan);
  assert.equal(sim.getSummary().rent, 700, 'today rent stays at the size used today');
  assert.equal(sim.getSummary().capitalSpending, 30000);
  assert.equal(sim.getSummary().operatingProfit, -700, 'capital investment is outside operating profit');
  assert.equal(sim.getFinanceOverview().dailyExpense, 1000);
  assert.equal(sim.hireStaff('hall').ok, true);
  assert.equal(sim.hireStaff('kitchen').ok, true);
  assertRoundTrip(sim);
  sim.nextDay(); sim.openDay();
  sim._spawnCustomer(); sim._spawnCustomer();
  assert.deepEqual(sim.state.customers.map(c => c.table), [1, 2, 3]);
  sim.closeDay();
  assert.equal(sim.getSummary().rent, 1000);
  assert.equal(sim.getSummary().wages, 1800);
  assert.equal(sim.state.loan.dailyPrincipal, 1000);
  assert.equal(sim.expandShop('large').cost, 36000);
  const expanded = sim.serialize();
  for (const id of ['large', 'medium', 'small', 'constructor']) {
    assert.equal(sim.expandShop(id).ok, false);
    assert.equal(sim.serialize(), expanded);
  }
  assertRoundTrip(sim);
  const poor = new CafeSimulation();
  const before = poor.serialize();
  assert.equal(poor.expandShop('medium').ok, false);
  assert.equal(poor.serialize(), before);
});

test('v2 saves reject loan provenance, cashflow, staff-roster, and accounting forgeries', () => {
  const sim = new CafeSimulation(null, { sizeId: 'small' });
  sim.hireStaff('hall'); sim.openDay(); sim.tick(12); sim.closeDay();
  const mutate = (fn) => { const save = JSON.parse(sim.serialize()); fn(save.state); assert.throws(() => new CafeSimulation(save)); };
  mutate(s => { s.loan.balance--; });
  mutate(s => { s.loan.totalPrincipalPaid++; });
  mutate(s => { s.loan.totalInterestPaid++; });
  mutate(s => { s.loan.originalPrincipal += 1000; s.loan.balance += 1000; });
  mutate(s => { s.loan.dailyPrincipal = 1; });
  mutate(s => { s.loan.interestDue = -1; });
  mutate(s => { s.loan.principalArrears = s.loan.balance + 1; });
  mutate(s => { s.shop.openingSizeId = 'medium'; });
  mutate(s => { s.staff.hired.kitchen = true; });
  mutate(s => { s.staff.shift.kitchen = true; s.totals.wages += 1000; s.totals.expenses += 1000; s.debt += 1000; });
  mutate(s => { s.totals.loanPrincipalPaid++; });
  mutate(s => { s.totals.interestAccrued++; });
  mutate(s => { s.history[0].netProfit++; });
  assertRoundTrip(sim);
});

// Produced by the original v1 engine at commit 1b38899, after a debt-bearing day and an active second-day job.
const LEGACY_V1_ACTIVE = {"version":1,"state":{"day":2,"phase":"open","minute":548.3999999999987,"elapsed":7,"cash":0,"debt":1100,"reputation":4.12,"inventory":{"beans":14,"milk":13,"matcha":7,"bread":16,"butter":12,"eggs":8,"greens":8,"cake":8},"customers":[{"id":"c2","name":"ハル","table":1,"menuId":"matcha","status":"ordered","waitRemaining":160.55083905509673,"waitTotal":162.55083905509673,"arrivalRemaining":0,"eatRemaining":0,"leaveRemaining":0,"timeWaited":2,"rating":0,"patienceFactor":0.9561814062064514,"style":1}],"jobs":{"coffee":{"menuId":"matcha","total":7,"remaining":5,"ready":false},"kitchen":null},"hand":null,"dirtyTables":[],"totals":{"startCash":0,"revenue":0,"tips":0,"ingredientCost":85,"expenses":0,"expensesPaid":0,"procurement":0,"served":0,"paid":0,"lost":0,"waste":0,"cleaned":0,"ratingTotal":0,"ratingCount":0,"debtPaid":0},"history":[{"day":1,"revenue":0,"tips":0,"sales":0,"ingredientCost":0,"expenses":1200,"operatingProfit":-1200,"cash":0,"startCash":100,"cashChange":-100,"debt":1100,"procurement":0,"purchaseBudget":100,"purchaseSpent":0,"served":0,"paid":0,"lost":1,"waste":0,"cleaned":0,"rating":0,"reputation":4.12,"inventory":{"beans":14,"milk":14,"matcha":8,"bread":16,"butter":12,"eggs":8,"greens":8,"cake":8},"pendingDelivery":{"beans":0,"milk":0,"matcha":0,"bread":0,"butter":0,"eggs":0,"greens":0,"cake":0}}],"purchaseBudget":0,"purchaseSpent":0,"pendingDelivery":{"beans":0,"milk":0,"matcha":0,"bread":0,"butter":0,"eggs":0,"greens":0,"cake":0},"lastDelivery":{"beans":0,"milk":0,"matcha":0,"bread":0,"butter":0,"eggs":0,"greens":0,"cake":0},"nextArrival":14,"nextCustomerId":3,"guestsSpawned":1,"lifetimeServed":0,"lifetimeRevenue":0,"seed":804324341}};

test('authentic v1 active service, outstanding bills, and daily history migrate without new borrowing', () => {
  const old = structuredClone(LEGACY_V1_ACTIVE);
  const sim = new CafeSimulation(old);
  assert.equal(sim.state.shop.sizeId, 'large');
  assert.equal(sim.state.shop.legacy, true);
  assert.equal(sim.state.loan.originalPrincipal, 0);
  assert.equal(sim.state.loan.balance, 0);
  assert.equal(sim.state.cash, old.state.cash);
  assert.equal(sim.state.debt, 1100);
  for (const field of ['day', 'phase', 'inventory', 'customers', 'jobs', 'elapsed']) assert.deepEqual(sim.state[field], old.state[field]);
  for (const [key, value] of Object.entries(old.state.history[0])) assert.deepEqual(sim.state.history[0][key], value);
  assert.deepEqual(sim.state.staff.hired, { hall: false, kitchen: false });
  assert.equal(JSON.parse(sim.serialize()).version, SAVE_VERSION);
  assertRoundTrip(sim);
  sim.closeDay();
  assert.equal(sim.state.debt, 1100 + DAILY_EXPENSE);
  assert.equal(sim.state.loan.totalInterestAccrued, 0);
  assertRoundTrip(sim);
  const malformed = structuredClone(old); malformed.state.cash++;
  assert.throws(() => new CafeSimulation(malformed), 'migration must validate old accounting first');
});
