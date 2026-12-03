import test from 'node:test';
import assert from 'node:assert/strict';
import { CRAFT_PROFILES, getCraftSteps, getCraftProfile, scoreTarget, scoreAlignment, gradeScore, tracePoints, isTraceHit, checkoutAmounts } from '../src/craft-profiles.js';
import { MENU } from '../src/economy-data.js';

test('every catalog product has an explicit playable profile and deterministic unique stage IDs', () => {
  const kinds=new Set(['measure','dial','pressure','align','steam','trace','timing','sequence','clean','change']);
  for(const menu of MENU){
    assert.ok(Object.hasOwn(CRAFT_PROFILES,menu.craftProfile),`${menu.id} must not fall back to an unrelated recipe`);
    const steps=getCraftSteps(menu.craftProfile);
    assert.ok(steps.length>=2&&steps.length<=9);
    assert.equal(new Set(steps.map(s=>s.id)).size,steps.length,`${menu.id} stages identify saved progress unambiguously`);
    assert.deepEqual(steps,getCraftSteps(menu.craftProfile));
    for(const s of steps){assert.ok(kinds.has(s.kind));assert.ok(s.title&&s.instruction);}
  }
  assert.deepEqual(getCraftSteps('latte').map(s=>s.id),['dose','grind','tamp','lock','extract','milk','steam','pour']);
  assert.equal(getCraftSteps('checkout')[0].kind,'change');
  assert.equal(getCraftSteps('clean')[0].kind,'clean');
});

test('scores reward accuracy, remain bounded and reject non-finite inputs', () => {
  assert.equal(scoreTarget(18,18,1),100);
  assert.ok(scoreTarget(18.8,18,1)>scoreTarget(20,18,1));
  assert.equal(scoreTarget(100,18,1),0);
  for(const invalid of [NaN,Infinity,-Infinity,undefined,'18'])assert.equal(scoreTarget(invalid,18,1),0);
  assert.equal(scoreTarget(18,18,0),0);
  for(let value=-100;value<=200;value+=.37){const score=scoreTarget(value,36,2.5);assert.ok(Number.isInteger(score)&&score>=0&&score<=100);}
  assert.equal(scoreAlignment(50,45),100);
  assert.ok(scoreAlignment(54,45)>scoreAlignment(64,45));
  assert.equal(scoreAlignment(NaN,45),0);
  assert.equal(gradeScore(100).rank,'S');assert.equal(gradeScore(60).rank,'B');assert.equal(gradeScore(NaN).rank,'C');
});

test('profile lookup and returned arrays cannot mutate shared recipe or expose prototype properties', () => {
  const latte=getCraftSteps('latte');latte[0].target=1000;
  assert.equal(getCraftSteps('latte')[0].target,18);
  const sandwich=getCraftSteps('sandwich');sandwich[0].items[0]='changed';
  assert.equal(getCraftSteps('sandwich')[0].items[0],'下のパン');
  for(const id of ['unknown','constructor','__proto__'])assert.equal(getCraftProfile(id),CRAFT_PROFILES.drip);
  assert.deepEqual(getCraftSteps('iced-latte'),getCraftSteps('iced_latte'));
  assert.notEqual(getCraftSteps('cappuccino').find(s=>s.id==='steam').airUntil,getCraftSteps('flat_white').find(s=>s.id==='steam').airUntil);
  assert.equal(getCraftSteps('cocoa').find(s=>s.id==='cocoa_dose').target,10,'one cocoa inventory serving is 10g');
  assert.equal(getCraftSteps('tea')[0].kind,'sequence','tea uses the catalog tea bag rather than loose-leaf grams');
});

test('trace geometry gives reachable ordered points and tolerates touch input without accepting far-away hits', () => {
  for(const pattern of ['heart','spiral','zigzag','diagonal']){
    const points=tracePoints(pattern);assert.ok(points.length>=5);
    for(const p of points){assert.ok(p.every(n=>n>=0&&n<=100));assert.equal(isTraceHit(p[0],p[1],p),true);}
    assert.equal(isTraceHit(-100,-100,points[0]),false);
    const first=points[0][0];points[0][0]=-100;assert.equal(tracePoints(pattern)[0][0],first);
  }
  assert.equal(isTraceHit(NaN,10,[10,10]),false);
});

test('cashier uses the exact receipt amount and a sufficient tender, including zero change and awkward yen totals', () => {
  assert.deepEqual(checkoutAmounts({amount:1360,tender:2000}),{amount:1360,tender:2000,change:640});
  assert.deepEqual(checkoutAmounts({amount:680,tender:680}),{amount:680,tender:680,change:0});
  assert.equal(checkoutAmounts({amount:1700}).change,300);
  assert.equal(checkoutAmounts({amount:1999,tender:1000}).change,1);
  assert.equal(checkoutAmounts({amount:NaN}).amount,680);
  for(const amount of [100,580,1057,4250,19999]){const c=checkoutAmounts({amount});assert.equal(c.amount+c.change,c.tender);assert.ok(c.change>=0&&Number.isSafeInteger(c.change));}
});
