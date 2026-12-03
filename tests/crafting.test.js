import test from 'node:test';
import assert from 'node:assert/strict';
import { CafeSimulation, MENU, INGREDIENTS, SAVE_VERSION, quoteOpening } from '../src/simulation.js';
import { getCraftSteps } from '../src/craft-profiles.js';

const restore = sim => { const copy = new CafeSimulation(sim.serialize()); assert.deepEqual(copy.state, sim.state); return copy; };
const assertAccounts = sim => {
  const s = sim.state, l = s.lifetime;
  assert.equal(s.cash, s.openingCash + l.revenue - l.expensesPaid - l.procurement - l.capitalSpending - l.depositAdded - l.loanPrincipalPaid - l.loanInterestPaid - l.ownerDraw);
  assert.equal(s.stockLots.reduce((sum, lot) => sum + lot.quantity * lot.unitCost, 0), quoteOpening(s.openingPlan).openingStockCost + l.stockReceived - l.ingredientCost);
};
function onlySell(sim, id) { for (const m of sim.getMenuCatalog()) if (m.id !== id && sim.state.menu[m.id].enabled) assert.equal(sim.setMenuEnabled(m.id, false).ok, true); }
function order(sim, seed = 6) {
  sim.state.seed = seed; assert.equal(sim.openDay().ok, true);
  for (let i = 0; i < 850 && !sim.state.customers.some(c => c.status === 'waiting'); i++) sim.tick(1);
  const c = sim.state.customers.find(c => c.status === 'waiting'); assert.ok(c, 'a scheduled party can place this order');
  assert.equal(sim.takeOrder(c.id).ok, true); sim.requestClosing(); return c;
}
function finishCraft(sim, station, score = 90) {
  const job = sim.getActiveCraft(station); assert.ok(job);
  let answer;
  for (const step of getCraftSteps(job.craft.profileId).slice(job.craft.stepIndex)) answer = sim.submitCraftStep(station, step.id, score);
  assert.equal(answer.ok, true); assert.equal(answer.completed, true); return answer;
}
function finishPreparation(sim, p, score = 90) {
  const started = sim.beginCraft(p.menuId, p.quantity, p.customerId, p.preparationId); assert.equal(started.ok, true, started.message);
  finishCraft(sim, p.station, score); return sim.collectDish(p.station);
}
function createBreakfast(sim, components = [{ menuId: 'coffee', quantity: 1 }, { menuId: 'toast', quantity: 1 }]) {
  const r = sim.createSetMenu({ name: '朝のこもれびセット', components, price: 980 }); assert.equal(r.ok, true, r.message); return r.id;
}

// This fixture is the exact v3 envelope shape: no new recipes, stock keys or craft metadata.
function asV3(sim) {
  const save = JSON.parse(sim.serialize()); save.version = 3;
  const oldMenu = new Set(['coffee', 'latte', 'matcha', 'toast', 'sandwich', 'cake']);
  const oldStock = new Set(['beans', 'milk', 'matcha', 'bread', 'butter', 'eggs', 'greens', 'cake']);
  save.state.menu = Object.fromEntries(Object.entries(save.state.menu).filter(([id]) => oldMenu.has(id)));
  for (const key of ['inventory', 'pendingDelivery', 'lastDelivery']) save.state[key] = Object.fromEntries(Object.entries(save.state[key]).filter(([id]) => oldStock.has(id)));
  for (const key of ['customMenus', 'nextCustomMenuId', 'craftStats', 'craftPractice', 'lastCraftResult']) delete save.state[key];
  for (const job of Object.values(save.state.jobs)) if (job) { delete job.mode; delete job.preparationId; }
  return save;
}

test('the expanded recipe library keeps the researched opening balance and original selling menu', () => {
  const sim = new CafeSimulation();
  assert.equal(SAVE_VERSION, 4); assert.equal(MENU.length, 24); assert.equal(Object.keys(INGREDIENTS).length, 15);
  assert.deepEqual(sim.getMenuCatalog().filter(m => sim.state.menu[m.id].enabled).map(m => m.id), ['coffee', 'latte', 'toast', 'sandwich']);
  assert.equal(quoteOpening().totalCost, 6116041); assert.equal(sim.state.cash, 958500);
  assert.equal(sim.state.loan.balance, 3116041); assert.equal(sim.getDemandForecast().expected, 25);
  for (const m of MENU) assert.ok(getCraftSteps(m.craftProfile).length > 0, `${m.id} has a recipe sequence`);
  for (const id of ['tea','cocoa','jam','cheese','ham','yogurt','berries']) assert.equal(sim.state.inventory[id], 0);
  restore(sim);
});

test('manual latte work consumes materials once, records ordered stages and survives save/resume', () => {
  let sim = new CafeSimulation(); onlySell(sim, 'latte'); const c = order(sim), stock = { ...sim.state.inventory };
  const started = sim.beginCraft('latte', c.quantity, c.id); assert.equal(started.ok, true);
  assert.equal(sim.state.inventory.beans, stock.beans - c.quantity); assert.equal(sim.state.inventory.milk, stock.milk - c.quantity);
  const job = sim.state.jobs.coffee, steps = getCraftSteps('latte'); assert.equal(steps.length, 8);
  for (const action of [() => sim.beginCraft('latte', c.quantity, c.id), () => sim.submitCraftStep('coffee', steps[1].id, 100), () => sim.submitCraftStep('coffee', steps[0].id, NaN), () => sim.submitCraftStep('coffee', steps[0].id, 101)]) {
    const before = sim.serialize(); assert.equal(action().ok, false); assert.equal(sim.serialize(), before);
  }
  assert.equal(sim.submitCraftStep('coffee', steps[0].id, 95).ok, true);
  const afterDose = sim.serialize(); assert.equal(sim.submitCraftStep('coffee', steps[0].id, 95).ok, false); assert.equal(sim.serialize(), afterDose);
  const remaining = job.remaining; sim.tick(1); assert.equal(job.remaining, remaining, 'a manual job does not finish by waiting');
  sim = restore(sim); assert.equal(sim.state.jobs.coffee.craft.stepIndex, 1);
  const result = finishCraft(sim, 'coffee', 95); assert.ok(result.quality > job.baseQuality); assert.ok(result.skillGain > 0);
  assert.equal(sim.state.craftStats.completed, 1); assert.equal(sim.state.jobs.coffee.ready, true);
  assert.equal(sim.submitCraftStep('coffee', steps.at(-1).id, 95).ok, false);
  assert.equal(sim.collectDish('coffee').ok, true); assert.equal(sim.serve(c.id).ok, true);
  const customer = sim.state.customers.find(g => g.id === c.id); assert.equal(customer.quality, result.quality);
  assert.equal(sim.state.totals.revenue, 0); sim.tick(customer.eatRemaining); assert.equal(sim.checkout(customer.id).ok, true);
  assertAccounts(sim); restore(sim);
});

test('craft results meaningfully alter quality and cannot grant unbounded skill', () => {
  const sim = new CafeSimulation(); onlySell(sim, 'latte'); const c = order(sim); sim.beginCraft('latte', c.quantity, c.id);
  const high = restore(sim), low = restore(sim), before = sim.state.skills.coffee;
  const a = finishCraft(high, 'coffee', 100), b = finishCraft(low, 'coffee', 0);
  assert.ok(a.quality > b.quality + 20); assert.ok(a.quality <= 100 && b.quality >= 0);
  assert.ok(high.state.skills.coffee > before && high.state.skills.coffee < before + 3);
  assert.equal(high.state.totals.ingredientCost, low.state.totals.ingredientCost);
  assertAccounts(high); restore(high); restore(low);
});

test('a multi-person set requires every component at its actual station and charges its set price once', () => {
  let sim = new CafeSimulation(); const setId = createBreakfast(sim, [{ menuId: 'coffee', quantity: 2 }, { menuId: 'toast', quantity: 1 }]);
  onlySell(sim, setId); const c = order(sim); assert.equal(c.quantity, 4);
  const initial = { ...sim.state.inventory }, cash = sim.state.cash, pending = sim.getPendingPreparations();
  assert.deepEqual(pending.map(p => [p.menuId,p.quantity,p.station]), [['coffee',8,'coffee'],['toast',4,'kitchen']]);
  const before = sim.serialize(); assert.equal(sim.startCooking(setId, c.quantity, c.id).ok, false); assert.equal(sim.serialize(), before);
  assert.equal(finishPreparation(sim, pending[0]).ok, true); assert.equal(sim.state.hand, null);
  assert.equal(sim.getOrderProgress(c.id).collected, 1); assert.equal(sim.serve(c.id).ok, false);
  sim = restore(sim); const next = sim.getPendingPreparations('kitchen')[0]; assert.equal(finishPreparation(sim, next).ok, true);
  assert.equal(sim.state.hand.menuId, setId); assert.equal(sim.state.hand.items.length, 2); assert.equal(sim.state.hand.quantity, 4);
  assert.equal(sim.state.inventory.beans, initial.beans - 8); assert.equal(sim.state.inventory.bread, initial.bread - 4); assert.equal(sim.state.inventory.butter, initial.butter - 4);
  assert.equal(sim.getPendingPreparations().length, 0); restore(sim);
  assert.equal(sim.serve(c.id).ok, true); assert.equal(sim.state.cash, cash);
  const guest = sim.state.customers.find(g => g.id === c.id); sim.tick(guest.eatRemaining); const paid = sim.checkout(c.id);
  assert.equal(paid.amount, 980 * 4); assert.equal(sim.state.cash, cash + 3920); assert.equal(sim.state.menu[setId].salesCount, 4);
  assert.equal(sim.checkout(c.id).ok, false); sim.closeDay(); assertAccounts(sim); restore(sim);
});

test('set components remain on the pass when the tray is occupied, then assemble without consuming twice', () => {
  const sim = new CafeSimulation(), setId = createBreakfast(sim); onlySell(sim, setId); const c = order(sim);
  // An unrelated single meal can occupy the tray while this order is being assembled.
  sim.state.menu.sandwich.enabled = true;
  assert.equal(sim.beginCraft('sandwich', 1).ok, true); finishCraft(sim, 'kitchen'); assert.equal(sim.collectDish('kitchen').ok, true);
  const inventory = { ...sim.state.inventory };
  for (const p of sim.getPendingPreparations()) assert.equal(finishPreparation(sim, p).ok, true);
  assert.equal(sim.state.hand.menuId, 'sandwich'); assert.equal(sim.getOrderProgress(c.id).readyToAssemble, true);
  assert.equal(sim.assembleOrder(c.id).ok, false); restore(sim);
  assert.equal(sim.discardHand().ok, true); assert.equal(sim.assembleOrder(c.id).ok, true);
  assert.equal(sim.state.inventory.beans, inventory.beans - c.quantity);
  assert.equal(sim.state.inventory.bread, inventory.bread - c.quantity);
  assert.equal(sim.assembleOrder(c.id).ok, false); assertAccounts(sim); restore(sim);
});

test('manual cancellation and lost set orders record each consumed component as waste once', () => {
  const sim = new CafeSimulation(), setId = createBreakfast(sim); onlySell(sim, setId); const c = order(sim);
  const first = sim.getPendingPreparations()[0]; sim.beginCraft(first.menuId, first.quantity, c.id, first.preparationId);
  const firstCost = sim.state.jobs[first.station].cost; assert.equal(sim.cancelCraft(first.station).ok, true);
  assert.equal(sim.state.totals.wasteCost, firstCost); assert.equal(sim.cancelCraft(first.station).ok, false);
  finishPreparation(sim, sim.getPendingPreparations()[0]);
  const last = sim.getPendingPreparations()[0]; sim.beginCraft(last.menuId, last.quantity, c.id, last.preparationId);
  const expected = sim.state.totals.ingredientCost;
  sim.tick(c.waitRemaining + 5); assert.equal(sim.state.jobs.coffee, null); assert.equal(sim.state.jobs.kitchen, null);
  assert.equal(sim.state.customers.length, 0); assert.equal(sim.state.totals.wasteCost, expected);
  sim.closeDay(); assert.equal(sim.state.totals.wasteCost, expected); assertAccounts(sim); restore(sim);
});

test('a closed craft practice commits stock and time once and resumes through every stage', () => {
  let sim = new CafeSimulation(); sim.restDay(); const stock = { ...sim.state.inventory }, skill = sim.state.skills.coffee;
  assert.equal(sim.beginCraftPractice('latte').ok, true); assert.equal(sim.state.afterHoursMinutes, 90);
  assert.equal(sim.state.inventory.beans, stock.beans - 1); assert.equal(sim.state.inventory.milk, stock.milk - 1);
  const steps = getCraftSteps('latte'); sim.submitCraftPracticeStep(steps[0].id, 90); sim = restore(sim);
  for (const action of [() => sim.beginCraftPractice('coffee'), () => sim.nextDay(), () => sim.submitCraftPracticeStep(steps[0].id, 90)]) {
    const before = sim.serialize(); assert.equal(action().ok, false); assert.equal(sim.serialize(), before);
  }
  let answer; for (const step of steps.slice(1)) answer = sim.submitCraftPracticeStep(step.id, 90);
  assert.equal(answer.completed, true); assert.equal(sim.state.craftPractice, null); assert.equal(sim.state.afterHoursMinutes, 90);
  assert.ok(sim.state.skills.coffee > skill); assert.equal(sim.state.craftStats.practice, 1);
  assert.equal(sim.state.totals.practiceCost, INGREDIENTS.beans.cost + INGREDIENTS.milk.cost);
  assert.equal(sim.submitCraftPracticeStep(steps.at(-1).id, 90).ok, false); assertAccounts(sim); restore(sim);
  assert.equal(sim.beginCraftPractice('latte').ok, true); const cost = sim.state.totals.ingredientCost;
  assert.equal(sim.cancelCraftPractice().ok, true); assert.equal(sim.state.afterHoursMinutes, 60); assert.equal(sim.state.totals.ingredientCost, cost);
  assert.equal(sim.nextDay().ok, true); restore(sim);
});

test('custom recipes and sets validate references, prices and editing while preserving their recipes', () => {
  const sim = new CafeSimulation(), before = sim.serialize();
  for (const input of [{name:'',baseMenuId:'coffee',price:600},{name:'<bad>',baseMenuId:'coffee',price:600},{name:'未開発',baseMenuId:'cocoa',price:600},{name:'安すぎ',baseMenuId:'coffee',price:1}]) {
    assert.equal(sim.createCustomMenu(input).ok, false); assert.equal(sim.serialize(), before);
  }
  const custom = sim.createCustomMenu({name:'こもれびブレンド',baseMenuId:'coffee',price:640}); assert.equal(custom.ok, true);
  assert.deepEqual(sim.getMenu(custom.id).recipe, sim.getMenu('coffee').recipe); assert.equal(sim.getMenu(custom.id).basePrice, sim.getMenu('coffee').basePrice);
  assert.equal(sim.state.menu[custom.id].recipeLevel, sim.state.menu.coffee.recipeLevel);
  const setId = createBreakfast(sim, [{menuId:custom.id,quantity:1},{menuId:'toast',quantity:1}]);
  assert.equal(sim.removeCustomMenu(custom.id).ok, false);
  for (const components of [[{menuId:'coffee',quantity:1}], [{menuId:'coffee',quantity:1},{menuId:'coffee',quantity:1}], [{menuId:setId,quantity:1},{menuId:'toast',quantity:1}], [{menuId:'coffee',quantity:3},{menuId:'toast',quantity:1}], [{menuId:'coffee',quantity:2},{menuId:'latte',quantity:2},{menuId:'toast',quantity:1}]]) {
    const snapshot = sim.serialize(); assert.equal(sim.createSetMenu({name:'不正セット',components,price:1000}).ok, false); assert.equal(sim.serialize(), snapshot);
  }
  assert.equal(sim.updateSetMenu(setId,{name:'ゆったり朝セット',components:[{menuId:custom.id,quantity:1},{menuId:'sandwich',quantity:1}],price:1350}).ok, true);
  assert.equal(sim.getMenu(setId).name, 'ゆったり朝セット'); assert.equal(sim.state.menu[setId].price, 1350); restore(sim);
  sim.openDay(); const snap=sim.serialize(); assert.equal(sim.removeCustomMenu(setId).ok,false); assert.equal(sim.serialize(),snap);
  sim.closeDay(); assert.equal(sim.removeCustomMenu(setId).ok,true); assert.equal(sim.removeCustomMenu(custom.id).ok,true); restore(sim);
});

test('valid v3 saves migrate money, inventory, loan and active jobs without refinancing', () => {
  const sim = new CafeSimulation(); sim.placeOrder({beans:1,milk:2}); const c = order(sim); sim.startCooking(c.menuId,c.quantity,c.id); sim.tick(1);
  const old = asV3(sim), migrated = new CafeSimulation(old), s = migrated.state;
  for (const key of ['cash','loan','assets','stockLots','deliveries','months','lifetime','totals','customers']) assert.deepEqual(s[key], old.state[key], key);
  assert.deepEqual(s.jobs,old.state.jobs); assert.equal(s.customMenus.length,0); assert.equal(Object.keys(s.menu).length,24);
  assert.equal(s.inventory.tea,0); assert.equal(migrated.state.afterHoursMinutes,old.state.afterHoursMinutes); restore(migrated);
  const time=Object.values(s.jobs).find(Boolean).remaining; migrated.tick(time);
  assert.equal(migrated.collectDish(migrated.getMenu(c.menuId).station).ok,true); assert.equal(migrated.serve(c.id).ok,true); assertAccounts(migrated); restore(migrated);
  const corrupt = structuredClone(old); corrupt.state.cash++; assert.throws(()=>new CafeSimulation(corrupt));
  const missing = structuredClone(old); delete missing.state.inventory.beans; assert.throws(()=>new CafeSimulation(missing));
  assert.throws(()=>new CafeSimulation({...old,version:2}));
});

test('forged craft order, staged quantity and dynamic references are rejected on load', () => {
  const sim = new CafeSimulation(); onlySell(sim,'latte'); const c = order(sim); sim.beginCraft('latte',c.quantity,c.id);
  for (const mutate of [s=>s.jobs.coffee.craft.stepIndex=2,s=>s.jobs.coffee.craft.results=[{stepId:'pour',score:100}],s=>s.jobs.coffee.craft.profileId='toast',s=>s.jobs.coffee.baseQuality=1000,s=>s.jobs.coffee.preparationId='unknown']) {
    const save=JSON.parse(sim.serialize());mutate(save.state);assert.throws(()=>new CafeSimulation(save));
  }
  const second=new CafeSimulation(),id=createBreakfast(second);onlySell(second,id);const guest=order(second);finishPreparation(second,second.getPendingPreparations()[0]);
  const bad=JSON.parse(second.serialize());bad.state.customers.find(c=>c.id===guest.id).preparedDishes[0].quantity++;assert.throws(()=>new CafeSimulation(bad));
  const badSet=JSON.parse(second.serialize());badSet.state.customMenus[0].components[0].menuId=id;assert.throws(()=>new CafeSimulation(badSet));
});

test('service minigames reward an actual checkout or cleaning action once', () => {
  const sim=new CafeSimulation();onlySell(sim,'coffee');const c=order(sim);finishPreparation(sim,sim.getPendingPreparations()[0]);sim.serve(c.id);sim.tick(c.eatRemaining);
  let before=sim.serialize();assert.equal(sim.completeServiceTask('checkout',c.id,Infinity).ok,false);assert.equal(sim.serialize(),before);
  const a=sim.completeServiceTask('checkout',c.id,95);assert.equal(a.ok,true);assert.ok(a.skillGain>0);const cash=sim.state.cash;
  before=sim.serialize();assert.equal(sim.completeServiceTask('checkout',c.id,95).ok,false);assert.equal(sim.serialize(),before);assert.equal(sim.state.cash,cash);
  assert.equal(sim.completeServiceTask('clean',c.table,90).ok,true);
  before=sim.serialize();assert.equal(sim.completeServiceTask('clean',c.table,90).ok,false);assert.equal(sim.serialize(),before);assertAccounts(sim);restore(sim);
});

test('automatic owner and hired staff prepare and sell real sets through shared component operations', () => {
  for (const staffed of [false,true]) {
    const sim=new CafeSimulation(),id=createBreakfast(sim);onlySell(sim,id);
    if(staffed){sim.hireStaff('hall');sim.hireStaff('kitchen');}
    assert.equal(sim.placeOrder(sim.suggestMonthlyOrder()).ok,true);assert.equal(sim.simulateDay().ok,true);
    assert.ok(sim.state.totals.paid>0);assert.equal(sim.state.totals.revenue,sim.state.totals.paid*980);
    assert.ok(sim.state.totals.ingredientCost>0);assert.equal(sim.state.craftStats.completed,0,'staff/autoplay never fabricate manual scores');
    assertAccounts(sim);restore(sim);
  }
});
