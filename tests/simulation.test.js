import test from 'node:test';
import assert from 'node:assert/strict';
import { CafeSimulation, INGREDIENTS, MENU, DAILY_EXPENSE, CLOSE_MINUTE } from '../src/simulation.js';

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
  assert.equal(close.summary.operatingProfit, receipt.amount - INGREDIENTS.beans.cost - DAILY_EXPENSE);
  assert.equal(sim.state.cash, initialCash + receipt.amount - DAILY_EXPENSE);
  assert.equal(sim.setBudget(2000).ok, true);
  const purchase = sim.placeOrder({ beans: 2, milk: 1 });
  assert.equal(purchase.ok, true);
  const expectedCost = 2 * INGREDIENTS.beans.pack * INGREDIENTS.beans.cost + INGREDIENTS.milk.pack * INGREDIENTS.milk.cost;
  assert.equal(purchase.total, expectedCost);
  assert.equal(sim.state.cash, initialCash + receipt.amount - DAILY_EXPENSE - expectedCost);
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
  assert.equal(sim.state.cash, cashAtMorning + receipt2.amount - DAILY_EXPENSE);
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
  for (const cart of [{ beans: -1 }, { beans: 1.5 }, { beans: NaN }, { unknown: 1 }, { beans: 1000 }, { beans: 2 }, {}, null]) {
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
  assert.equal(sim.state.debt, DAILY_EXPENSE - 100);
  assert.equal(sim.getSummary().expenses, DAILY_EXPENSE);
  assert.equal(new CafeSimulation(sim.serialize()).state.debt, 1100);
  sim.nextDay();
  const c = firstOrder(sim);
  sim.requestClosing();
  cookAndServe(sim, c);
  const receipt = finishMeal(sim, c);
  assert.equal(sim.state.cash, 0);
  assert.equal(sim.state.debt, 1100 - receipt.amount);
  assert.equal(sim.state.totals.debtPaid, receipt.amount);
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
