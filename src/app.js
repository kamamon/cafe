import { CafeSimulation, INGREDIENTS, MENU, SHOP_SIZES } from './simulation.js';
import { DEFAULT_OPENING_PLAN } from './economy-data.js';
import { createManagementUI } from './management.js';
import { createCafeWorld, WORLD_LAYOUT } from './world.js';
import { createMiniGameUI } from './minigames.js';
import { getCraftSteps } from './craft-profiles.js';

const $ = (id) => document.getElementById(id);
const money = (n) => `${Number(n)<0?'−':''}¥${Math.abs(Math.round(Number(n)||0)).toLocaleString('ja-JP')}`;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const SAVE_KEY = 'komorebi.cafe.save.v4';
const PREVIOUS_SAVE_KEY = 'komorebi.cafe.save.v3';
const LEGACY_KEYS = ['komorebi.cafe.save.v1','komorebi.cafe.save.v2'];
let legacySave = null;
try { legacySave = LEGACY_KEYS.map(key=>localStorage.getItem(key)).find(Boolean)||null; } catch { /* Browser storage can be unavailable. */ }
const SETTINGS_KEY = 'komorebi.cafe.settings.v1';
const BASE_MENU_BY_ID = Object.fromEntries(MENU.map((m) => [m.id, m]));
const PHASE_NAMES = { prep:'開店準備', open:'営業中', closing:'ラストオーダー', closed:'本日の営業終了' };
const STATUS_NAMES = { arriving:'ご来店', waiting:'注文待ち', ordered:'調理待ち', eating:'お食事中', paying:'お会計', leaving:'お帰り' };
let settings = { sound:true, quality:'standard', sensitivity:1 };
let savedGame = null;
let saveWarningShown = false;
try {
  for (const key of [SAVE_KEY, PREVIOUS_SAVE_KEY]) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    try { savedGame = new CafeSimulation(raw).serialize(); break; } catch { /* Keep both originals and try the previous valid model. */ }
  }
} catch { savedGame = null; }
try {
  const preferences = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  if (preferences && typeof preferences === 'object') {
    if (typeof preferences.sound === 'boolean') settings.sound = preferences.sound;
    if (['standard','low'].includes(preferences.quality)) settings.quality = preferences.quality;
    if (Number.isFinite(preferences.sensitivity) && preferences.sensitivity >= 0.5 && preferences.sensitivity <= 1.8) settings.sensitivity = preferences.sensitivity;
  }
} catch { /* An unreadable preference must never hide a valid game save. */ }
let sim = new CafeSimulation();
let world;
let started = false;
let sheetKind = null;
let target = null;
let toastTimer;
let hudAccumulator = 0;
let saveAccumulator = 0;
let lastFrame = 0;
let currentOrderMarkup = '';
let previousPhase = sim.state.phase;
let previousCustomers = new Set();
let readyStations = new Set();
let audioContext;
let joystickPointer = null;
let lookPointer = null;
let navigationId = null;
let lookLast = { x:0, y:0 };
let stick = { x:0, y:0 };
const keys = new Set();
const management = createManagementUI({
  getSim:()=>sim, openSheet, closeSheet, act, toast, menuMark, beginGame,
  hasSave:()=>!!savedGame, updateWorld:syncWorld,
  openCraftDemo, openCraftPractice, resumeCraftPractice,
});
const miniGames = createMiniGameUI();
const showManagement = (tab='today') => management.showManagement(tab);
const showInventory = () => management.showInventory();
const showPurchase = () => management.showPurchase();
const showOpening = (step=0, reset=false) => management.showOpening(step,reset);

function menuInfo(id) {
  return sim.getMenu?.(id) || BASE_MENU_BY_ID[id] || { id, name:'商品', station:'kitchen', recipe:{}, craftProfile:'cake' };
}

function syncWorld() {
  world?.setMenuCatalog?.(sim.getMenuCatalog?.() || MENU);
  world?.update(0,sim.state);
}

function toast(message, good = true) {
  const node = $('toast');
  node.textContent = message;
  node.classList.toggle('is-error', !good);
  node.hidden = false;
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.classList.remove('show'); node.hidden = true; }, 3600);
}

function sound(kind = 'tap') {
  if (!settings.sound) return;
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audioContext.state === 'suspended') audioContext.resume();
    const notes = kind === 'cash' ? [660, 880, 1100] : kind === 'arrive' ? [880, 660] : kind === 'ready' ? [523, 659, 784] : kind === 'error' ? [180] : [520];
    notes.forEach((frequency, i) => {
      const oscillator = audioContext.createOscillator();
      const volume = audioContext.createGain();
      const at = audioContext.currentTime + i * 0.09;
      oscillator.type = 'sine'; oscillator.frequency.value = frequency;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(0.055, at + 0.012);
      volume.gain.exponentialRampToValueAtTime(0.001, at + 0.24);
      oscillator.connect(volume).connect(audioContext.destination);
      oscillator.start(at); oscillator.stop(at + 0.25);
    });
  } catch { /* Audio is an optional enhancement. */ }
}

function save() {
  if (!started) return;
  try {
    localStorage.setItem(SAVE_KEY, sim.serialize());
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    savedGame = sim.serialize();
  } catch {
    if (!saveWarningShown) { toast('自動保存ができません。メニューからセーブを書き出してください。', false); saveWarningShown = true; }
  }
}

function act(result, kind = 'tap') {
  if (!result) return false;
  toast(result.message || (result.ok ? '完了しました' : '今は操作できません'), result.ok);
  sound(result.ok ? kind : 'error');
  if (result.ok) { save(); syncWorld(); }
  renderHUD();
  return result.ok;
}

function stopInput() {
  keys.clear(); stick = { x:0, y:0 }; joystickPointer = null; lookPointer = null;
  $('joystickKnob').style.transform = 'translate(-50%, -50%)';
}

function openSheet(title, html, kind = 'generic') {
  if (miniGames.isOpen()) return;
  stopInput();
  sheetKind = kind;
  $('sheetTitle').textContent = title;
  $('sheetContent').innerHTML = html;
  $('sheetOverlay').hidden = false;
  $('sheetOverlay').setAttribute('aria-hidden', 'false');
  $('sheet').scrollTop = 0;
  $('sheetContent').scrollTop = 0;
  const selectedTab = $('sheetContent').querySelector('.sheet-tab.active');
  if (selectedTab) selectedTab.parentElement.scrollLeft = Math.max(0, selectedTab.offsetLeft - selectedTab.parentElement.offsetLeft - 8);
  $('closeSheet').focus({ preventScroll:true });
}

function closeSheet() {
  $('sheetOverlay').hidden = true;
  $('sheetOverlay').setAttribute('aria-hidden', 'true');
  sheetKind = null;
  stopInput();
  lastFrame = performance.now();
}

function menuMark(id) {
  const m = menuInfo(id);
  const marks = {coffee:'COFFEE',latte:'LATTE',matcha:'MATCHA',toast:'TOAST',sandwich:'SAND',cake:'CAKE'};
  const profileArt = {latte:'latte',iced_latte:'latte',cappuccino:'latte',flat_white:'latte',milk_tea:'latte',milk:'latte',matcha:'matcha',toast:'toast',french_toast:'toast',sandwich:'sandwich',cake:'cake',yogurt:'cake',salad:'sandwich'};
  const visual = m.baseMenuId || profileArt[m.craftProfile] || (m.station==='coffee'?'coffee':'sandwich');
  const kind = m.components?.length ? 'SET' : m.station === 'coffee' ? 'DRINK' : 'FOOD';
  return `<span class="dish-art dish-${esc(visual)}" aria-hidden="true"><span class="dish-shape"></span><small>${marks[id] || kind}</small></span>`;
}

function finishFocusedTask() {
  stopInput(); lastFrame = performance.now();
  syncWorld(); renderHUD();
}

function openCraftDemo(id) {
  const item = menuInfo(id);
  if (item.components?.length) {
    openSheet('セットの作り方', `<p class="muted">中の商品をそれぞれの設備で作り、そろえてから配膳します。体験したい商品を選んでください。</p><div class="sheet-actions">${item.components.map(c => `<button class="secondary" data-action="craft-demo" data-id="${esc(c.menuId)}">${esc(menuInfo(c.menuId).name)}の操作を体験</button>`).join('')}</div>`, 'craft-demo');
    return;
  }
  closeSheet();
  miniGames.open({
    profileId:item.craftProfile, menuName:item.name, quantity:1, mode:'demo',
    onComplete:()=>({ok:true}),
    onClose:()=>{ finishFocusedTask(); showManagement('menu'); },
  });
}

function startManualCooking(id, quantity, customerId, preparationId) {
  if (!act(sim.beginCraft(id, quantity, customerId, preparationId))) return;
  resumeCraft(menuInfo(id).station);
}

function resumeCraft(station) {
  const job = sim.getActiveCraft(station);
  if (!job) { toast('再開する調理はありません。', false); return; }
  const item = menuInfo(job.menuId);
  closeSheet();
  miniGames.open({
    profileId:job.craft.profileId || item.craftProfile, menuName:item.name,
    quantity:job.quantity, stepIndex:job.craft.stepIndex, results:job.craft.results, mode:'craft',
    onStep:({stepId,score})=>{
      const response = sim.submitCraftStep(station,stepId,score);
      if (response.ok) { save(); renderHUD(); }
      return response;
    },
    onComplete:({score})=>{
      save(); sound('ready');
      return {ok:true,message:`工程評価 ${Math.round(score)}点。完成品を台から受け取って配膳しましょう。`};
    },
    onClose:({completed}={})=>{
      finishFocusedTask();
      toast(completed ? `${item.name}が完成。目の前の台から受け取れます。` : '工程を保存しました。同じ設備の「調理を再開」から続けられます。');
      if (!completed && sim.getActiveCraft(station)) showCooking(station);
    },
  });
}

function openCraftPractice(id) {
  if (sim.state.craftPractice) {
    if (sim.state.craftPractice.menuId === id) return resumeCraftPractice();
    toast('取り組み中の練習を終えてから、別の商品を練習できます。',false); return;
  }
  if (act(sim.beginCraftPractice(id))) resumeCraftPractice();
}

function resumeCraftPractice() {
  const job = sim.state.craftPractice;
  if (!job) { toast('再開する練習はありません。',false); return; }
  const item = menuInfo(job.menuId);
  closeSheet();
  miniGames.open({
    profileId:job.craft.profileId || item.craftProfile, menuName:item.name, quantity:1,
    stepIndex:job.craft.stepIndex, results:job.craft.results, mode:'practice',
    onStep:({stepId,score})=>{
      const response=sim.submitCraftPracticeStep(stepId,score);
      if (response.ok) { save(); renderHUD(); }
      return response;
    },
    onComplete:({score})=>{ save();sound('ready');return {ok:true,message:`工程評価 ${Math.round(score)}点。練習の成果を熟練度に反映しました。`}; },
    onClose:()=>{ finishFocusedTask(); showManagement('practice'); },
  });
}

function openServiceTask(kind, targetId) {
  let context={}, name='テーブルの片づけ';
  if (kind==='checkout') {
    const customer=sim.state.customers.find(c=>c.id===targetId && c.status==='paying');
    if (!customer) { toast('このお客さまのお会計は完了しています。',false); return; }
    const amount=customer.amount;
    const tender=amount<=1000?1000:amount<=5000?5000:Math.ceil(amount/10000)*10000;
    context={amount,tender}; name=`テーブル${customer.table}のお会計`;
  } else {
    if (!sim.state.dirtyTables.includes(targetId)) { toast('このテーブルはきれいです。',false);return; }
    if (sim.state.elapsed<sim.state.cleaningReadyAt) { toast('洗い場で前の食器を片づけています。少し待ってから取りかかりましょう。',false);return; }
    name=`テーブル${targetId}の片づけ`;
  }
  closeSheet();
  miniGames.open({
    profileId:kind, menuName:name, mode:'service', context,
    onComplete:({score})=>{
      const response=sim.completeServiceTask(kind,targetId,score);
      act(response,kind==='checkout'?'cash':'ready');
      return response;
    },
    onClose:()=>{ finishFocusedTask(); if(kind==='checkout')showRegister(); },
  });
}

function phaseAction() {
  if (!started) return;
  if (sim.state.phase === 'prep') {
    if (act(sim.openDay(), 'arrive')) closeSheet();
  } else if (sim.state.phase === 'closed') showManagement('summary');
  else showManagement('today');
}

function beginGame(resume = false, openingPlan = DEFAULT_OPENING_PLAN) {
  if (resume && savedGame) {
    try { sim = new CafeSimulation(savedGame); } catch { toast('保存データを読み込めませんでした。新しくはじめる場合は開業プランを選んでください。', false); return; }
  } else { sim = new CafeSimulation(null, openingPlan); management.resetCart(); Object.assign(world.player,WORLD_LAYOUT.start); }
  started = true;
  navigationId = null;
  readyStations = new Set();
  $('introOverlay').hidden = true;
  closeSheet();
  world.setQuality(settings.quality);
  previousCustomers = new Set(sim.state.customers.map((c) => c.id));
  previousPhase = sim.state.phase;
  if (!resume) {
    showManagement('today');
    toast('開業しました。月間の仕入れ計画と価格を確認して、最初の営業をはじめましょう。');
  } else {
    toast(`${sim.state.day}日目のお店に戻りました。`);
    if (sim.state.phase === 'closed') showManagement('summary');
  }
  save(); renderHUD();
  syncWorld();
}

function orderCards(full = false) {
  const customers = sim.state.customers.filter((c) => c.status !== 'leaving');
  if (!customers.length) return `<div class="empty-state compact"><span class="caption">${sim.state.phase === 'prep' ? 'READY TO OPEN' : 'A MOMENT OF CALM'}</span><p>${sim.state.phase === 'prep' ? '仕入れを確認して開店しましょう。' : sim.state.phase === 'closed' ? 'おつかれさまでした。' : '次のお客さまを待っています。'}</p></div>`;
  const priority={paying:0,waiting:1,ordered:2,arriving:3,eating:4};
  const shown=full?customers:[...customers].sort((a,b)=>priority[a.status]-priority[b.status]).slice(0,2);
  const cards=shown.map((c) => {
    const known = !['arriving','waiting'].includes(c.status);
    const menu = menuInfo(c.menuId);
    const waiting = ['waiting','ordered'].includes(c.status);
    const percent = Math.max(0, Math.min(100, (c.waitRemaining / c.waitTotal) * 100));
    return `<button class="order-card ${c.status === 'paying' ? 'is-paying' : ''}" data-action="focus" data-id="table-${c.table}" aria-label="テーブル${c.table}に視線を向ける"><div class="order-card-top"><span class="table-number">T${c.table}</span><span class="order-status status-${c.status}">${STATUS_NAMES[c.status]}</span>${full ? `<span class="caption">${esc(c.name)} / ${c.quantity||1}名</span>` : ''}</div><strong>${known ? `${esc(menu?.name || 'お料理')} ×${c.quantity||1}` : c.status === 'arriving' ? 'いらっしゃいませ' : 'ご注文を伺う'}</strong>${waiting ? `<div class="progress-track patience" aria-label="お客様の待ち時間"><span class="progress-fill ${percent < 25 ? 'is-low' : ''}" style="width:${percent.toFixed(0)}%"></span></div>` : ''}${full && known ? `<span class="caption">${money((c.unitPrice??c.price??menu?.price)*(c.quantity||1))} · ${c.status === 'paying' ? 'レジで会計してください' : c.status === 'ordered' ? '商品を作って席へお届け' : 'タップでテーブルの方を向く'}</span>` : ''}</button>`;
  }).join('');
  return cards+(!full&&customers.length>2?`<button class="more-orders" data-action="orders">ほか ${customers.length-2} 組 · 注文一覧を開く</button>`:'');
}

function tutorialText() {
  const s = sim.state;
  if (s.phase === 'closed') return '営業終了。収支・在庫を確認し、練習や商品開発に取り組みましょう。';
  if (s.phase === 'prep') return '準備ができたら、上の「開店準備」をタップして開店。';
  if (s.hand) {
    const c = s.customers.find((c) => c.status === 'ordered' && (s.hand.customerId ? c.id === s.hand.customerId : c.menuId === s.hand.menuId && c.quantity === s.hand.quantity));
    return c ? `トレーの商品をテーブル${c.table}へ。席に近づいて「配膳する」。` : 'トレーに商品があります。注文を確認するかシンクで片づけましょう。';
  }
  if (Object.values(s.jobs).some((j) => j?.ready)) return 'お料理が完成しました。作った台へ戻って受け取りましょう。';
  if (s.customers.some(c=>c.status==='ordered'&&sim.getOrderProgress(c.id)?.readyToAssemble)) return 'セットの中身がそろいました。ドリンク台か調理台でトレーにまとめましょう。';
  if (Object.values(s.jobs).some(j=>j?.mode==='manual'&&!j.ready)) return '中断した調理があります。同じ設備の「調理を再開」で続けられます。';
  if (s.customers.some((c) => c.status === 'paying')) return 'お会計のお客さまがいます。カウンターのレジへ。';
  if (s.customers.some((c) => c.status === 'ordered')) return '注文を確認して、左側のドリンク台か調理台で作りましょう。';
  if (s.customers.some((c) => c.status === 'waiting')) return 'お客さまの席へ近づき、中央の点を向けて注文を受けましょう。';
  if (s.dirtyTables.length) return '空いたテーブルに近づいて食器を片づけましょう。';
  return '左で移動、画面をスワイプで見回す。目の前のものを操作できます。';
}

function navigationText() {
  if(!navigationId||!world)return '';
  const tableId=Number(navigationId.replace('table-',''));
  const point=navigationId.startsWith('table-')?WORLD_LAYOUT.tables.find(t=>t.id===tableId):WORLD_LAYOUT.stations[navigationId];
  if(!point)return '';
  const distance=Math.hypot(point.x-world.player.x,point.z-world.player.z);
  if(target?.id===navigationId){navigationId=null;return '';}
  const label=navigationId.startsWith('table-')?`テーブル${tableId}`:({coffee:'ドリンク台',kitchen:'調理台',register:'レジ',sink:'シンク',storage:'在庫棚',door:'入口'}[navigationId]);
  return `${label}まで ${distance.toFixed(1)}m（画面内） · 家具をよけて近づきましょう。`;
}

function renderHUD() {
  const s = sim.state;
  $('dayValue').textContent = String(s.day).padStart(2, '0');
  const min = Math.floor(s.minute);
  $('timeValue').textContent = `${String(Math.floor(min / 60)).padStart(2,'0')}:${String(min % 60).padStart(2,'0')}`;
  $('phaseLabel').textContent = PHASE_NAMES[s.phase];
  $('cashValue').textContent = money(s.cash);
  $('salesValue').textContent = money(s.totals.revenue);
  $('ratingValue').textContent = Number(s.reputation).toFixed(1);
  const loanOutstanding = s.loan.balance;
  $('loanStatus').textContent = loanOutstanding ? `借入 ${money(loanOutstanding)}` : s.loan.originalPrincipal ? 'ローン完済' : '借入なし';
  $('loanStatus').classList.toggle('has-arrears', s.loan.principalArrears > 0);
  $('loanStatus').setAttribute('aria-label', `ローン管理。残元金${money(s.loan.balance)}、未払い利息${money(s.loan.interestDue)}`);
  $('dayProgress').style.width = `${Math.max(0,Math.min(100,(s.minute - 540) / 540 * 100))}%`;
  const orderMarkup = orderCards();
  if (orderMarkup !== currentOrderMarkup) { $('orderList').innerHTML = orderMarkup; currentOrderMarkup = orderMarkup; }
  $('handInfo').hidden = !s.hand;
  if (s.hand) $('handInfo').innerHTML = `<span class="held-dot"></span><span>トレー</span><strong>${esc(menuInfo(s.hand.menuId)?.name || '商品')} ×${s.hand.quantity||1}</strong>`;
  $('soundButton').classList.toggle('is-muted', !settings.sound);
  $('soundButton').setAttribute('aria-label', settings.sound ? '効果音をオフにする' : '効果音をオンにする');
  $('soundButton').setAttribute('aria-pressed', String(settings.sound));
  let guide = $('guideText');
  if (!guide) { guide = document.createElement('div'); guide.id = 'guideText'; guide.className = 'guide-text'; $('gameUI').append(guide); }
  guide.textContent = navigationText() || tutorialText();
  guide.hidden = !started;
  updateInteraction();
}

function targetInfo(t) {
  if (!t) return { name:'店内を見回す', hint:'近づいて中央の点を合わせる', action:'操作する', disabled:true };
  const s = sim.state;
  if (t.type === 'table') {
    const c = s.customers.find((c) => c.table === t.tableId && c.status !== 'leaving');
    if (!c) return s.dirtyTables.includes(t.tableId) ? { name:`テーブル ${t.tableId}`,hint:'食器を片づけて次のお客さまを迎える',action:'片づける' } : { name:`テーブル ${t.tableId}`,hint:'お客さまを迎える準備ができています',action:'空席',disabled:true };
    if (c.status === 'arriving') return {name:`テーブル ${t.tableId}`, hint:`${c.name}さんが席へ向かっています`, action:'お席へご案内中',disabled:true};
    if (c.status === 'waiting') return {name:`テーブル ${t.tableId} · ${c.name}さん`,hint:'「注文を受ける」でご希望を伺います',action:'注文を受ける'};
    if (c.status === 'ordered') return {name:`テーブル ${t.tableId}`, hint:`ご注文：${menuInfo(c.menuId)?.name} ×${c.quantity||1}`,action:s.hand && (!s.hand.customerId||s.hand.customerId===c.id) ? '配膳する' : '注文を確認'};
    if (c.status === 'eating') return {name:`テーブル ${t.tableId}`,hint:'ゆっくりくつろいでいただいています',action:'お食事中',disabled:true};
    if (c.status === 'paying') return {name:`テーブル ${t.tableId}`,hint:'お会計の準備ができました。レジへ向かいましょう',action:'レジの方を向く'};
  }
  if (t.type === 'coffee' || t.type === 'kitchen') {
    const job = s.jobs[t.type];
    if (job?.ready) return {name:t.label, hint:`${menuInfo(job.menuId)?.name}ができました`,action:'トレーにのせる'};
    if (job?.mode==='manual') {
      const steps=getCraftSteps(job.craft?.profileId || menuInfo(job.menuId).craftProfile);
      return {name:t.label,hint:`${menuInfo(job.menuId).name} · 工程 ${(job.craft?.stepIndex||0)+1}/${steps.length}`,action:'調理を再開'};
    }
    if (job) return {name:t.label,hint:`${menuInfo(job.menuId)?.name} · あと${Math.ceil(job.remaining)}秒`,action:'調理中',disabled:true};
    if (s.customers.some(c=>c.status==='ordered'&&sim.getOrderProgress(c.id)?.readyToAssemble)) return {name:t.label,hint:'仕上がったセットをトレーにまとめられます。',action:'セットをまとめる'};
    return {name:t.label,hint:t.type === 'coffee' ? '豆を挽いて、一杯ずつ丁寧に。' : '焼きたての軽食と、手作りのおやつ。',action:'メニューを選ぶ'};
  }
  if (t.type === 'register') { const count = s.customers.filter(c=>c.status==='paying').length; return {name:'レジ',hint:count ? `${count}組のお会計をお待ちしています` : '売上とお会計を確認できます',action:count?'お会計する':'レジを確認'}; }
  if (t.type === 'storage') return {name:'食材ストック',hint:'在庫・分納予定・緊急便を確認',action:'在庫を見る'};
  if (t.type === 'sink') return {name:'シンク',hint:s.hand ? '手持ちの商品を廃棄できます' : '清潔なカフェで、おもてなし。',action:s.hand ? 'トレーを片づける' : '片づけ済み',disabled:!s.hand};
  if (t.type === 'door') return {name:'お店の入口',hint:s.phase==='prep'?'本日の準備ができたら開店しましょう':'営業時間と本日の経営を確認',action:s.phase==='prep'?'開店する':'営業を管理'};
  return {name:t.label,hint:'',action:'確認する'};
}

function updateInteraction() {
  if (!world) return;
  target = world.getTarget();
  const info = targetInfo(target);
  $('targetName').textContent = info.name;
  $('targetHint').textContent = info.hint;
  $('interactButton').textContent = info.action;
  $('interactButton').disabled = !!info.disabled || !started;
  $('interactionCard').classList.toggle('has-target', !!target);
  $('crosshair').classList.toggle('active', !!target);
}

function interact() {
  if (!started || sheetKind || miniGames.isOpen()) return;
  const t = world.getTarget();
  if (!t) return;
  const s = sim.state;
  if (t.type === 'table') {
    const c = s.customers.find((c) => c.table === t.tableId && c.status !== 'leaving');
    if (!c) { if (s.dirtyTables.includes(t.tableId)) openServiceTask('clean',t.tableId); return; }
    if (c.status === 'waiting') {
      if (act(sim.takeOrder(c.id), 'arrive')) { toast(`テーブル${c.table}：${menuInfo(c.menuId)?.name}を${c.quantity||1}点お願いします。`); }
    } else if (c.status === 'ordered') {
      if (s.hand && (!s.hand.customerId||s.hand.customerId===c.id)) act(sim.serve(c.id), 'ready');
      else showOrderDetail(c.id);
    } else if (c.status === 'paying') { world.focus('register'); toast('カウンターのレジへ移動してお会計してください。'); }
  } else if (t.type === 'coffee' || t.type === 'kitchen') {
    if (s.jobs[t.type]?.ready) act(sim.collectDish(t.type), 'ready');
    else if (s.jobs[t.type]?.mode==='manual') resumeCraft(t.type);
    else if (!s.jobs[t.type]) showCooking(t.type);
  } else if (t.type === 'register') showRegister();
  else if (t.type === 'storage') showInventory();
  else if (t.type === 'sink' && s.hand) openSheet('トレーを片づける', `<p>${esc(menuInfo(s.hand.menuId)?.name)}を廃棄します。使用した材料は戻りません。</p><div class="sheet-actions"><button class="secondary" data-action="close">戻る</button><button class="danger" data-action="discard">廃棄する</button></div>`, 'discard');
  else if (t.type === 'door') phaseAction();
}

const preparationLabels = {pending:'未着手',cooking:'調理中',ready:'受け取り待ち',staged:'仕上げ台に用意済み',tray:'トレーに用意済み'};

function orderProgressMarkup(customer) {
  const item=menuInfo(customer.menuId), progress=sim.getOrderProgress(customer.id);
  if (!item.components?.length || !progress) return '';
  return `<section class="set-progress"><h4>セットの準備 · ${progress.collected || 0} / ${progress.total || progress.components.length}</h4><div class="set-components">${progress.components.map(part=>`<div class="set-component"><span><strong>${esc(part.name || menuInfo(part.menuId).name)} ×${part.quantity}</strong><small>${part.station==='coffee'?'ドリンク台':'調理台'}</small></span><span class="status-badge ${part.status==='staged'||part.status==='tray'?'is-ready':''}">${preparationLabels[part.status] || '未着手'}</span></div>`).join('')}</div><p class="caption">中の商品をすべて調理・受け取りして、1組分のトレーにまとめます。</p></section>`;
}

function showOrderDetail(id) {
  const c=sim.state.customers.find(c=>c.id===id); if(!c)return;
  const m=menuInfo(c.menuId), quantity=c.quantity||1;
  const needed=Object.entries(m.recipe).map(([key,amount])=>`${INGREDIENTS[key].name} ${amount*quantity}${INGREDIENTS[key].unit}`).join(' / ');
  const parts=sim.getOrderProgress(c.id)?.components || [{station:m.station}];
  const stations=[...new Set(parts.map(part=>part.station))];
  openSheet(`テーブル ${c.table} のご注文`, `<div class="order-detail">${menuMark(m.id)}<span class="eyebrow">${esc(c.name)}さん / ${quantity}名</span><h3>${esc(m.name)} ×${quantity}</h3><p class="muted">${esc(m.description)}</p><strong class="amount">${money(c.amount??c.unitPrice*quantity)}</strong><p class="caption">材料：${esc(needed)}</p><p>${m.components?.length?'ドリンクと料理をそれぞれ作り、すべてそろえて配膳します。':'材料を量り、工程を操作して人数分を仕上げましょう。'}</p></div>${orderProgressMarkup(c)}<div class="sheet-actions">${stations.map(station=>`<button class="primary" data-action="focus" data-id="${station}">${station==='coffee'?'ドリンク台':'調理台'}の方を向く</button>`).join('')}${sim.availableServings(m.id)<quantity&&!parts.some(part=>part.status!=='pending')?`<button class="secondary" data-action="decline" data-id="${c.id}">品切れをお伝えする</button>`:''}</div>`, 'order');
}

function showCooking(station) {
  const s=sim.state, job=s.jobs[station];
  const pending=sim.getPendingPreparations(station);
  const assembled=s.customers.filter(c=>c.status==='ordered'&&sim.getOrderProgress(c.id)?.readyToAssemble);
  const assembly=assembled.map(c=>`<section class="assembled-order"><span class="status-badge">T${c.table} / ${c.quantity}名</span><h3>${esc(menuInfo(c.menuId).name)}</h3>${orderProgressMarkup(c)}<button class="primary full-width" data-action="assemble-order" data-id="${c.id}" ${s.hand?'disabled':''}>${s.hand?'先に手持ちのトレーを配膳':'セットをトレーにまとめる'}</button></section>`).join('');
  const current=job?`<section class="current-preparation"><span class="eyebrow">この設備の作業</span><h3>${esc(menuInfo(job.menuId).name)} ×${job.quantity}</h3>${job.ready?`<button class="primary full-width" data-action="collect-dish" data-id="${station}">完成品を受け取る</button>`:job.mode==='manual'?`<button class="primary full-width" data-action="resume-craft" data-id="${station}">調理を再開する · 工程 ${(job.craft?.stepIndex||0)+1}</button><button class="text-button full-width" data-action="cancel-craft-confirm" data-id="${station}">この仕込みを中止する</button>`:`<p>調理中 · あと${Math.ceil(job.remaining)}秒</p>`}</section>`:'';
  const html=pending.map(part=>{
    const m=menuInfo(part.menuId), count=sim.availableServings(m.id);
    const c=s.customers.find(c=>c.id===part.customerId);
    const isSet=menuInfo(c?.menuId).components?.length;
    const steps=getCraftSteps(m.craftProfile);
    return `<button class="menu-card is-requested" data-action="cook" data-id="${m.id}" data-customer="${part.customerId}" data-preparation="${esc(part.preparationId || '')}" data-quantity="${part.quantity}" ${job||count<part.quantity?'disabled':''}>${menuMark(m.id)}<div class="menu-card-content"><span class="status-badge">T${part.table || c?.table} / ${c?.quantity || 1}名のご注文</span><strong>${esc(m.name)} ×${part.quantity}</strong>${isSet?`<span class="caption">${esc(menuInfo(c.menuId).name)}の一品</span>`:''}<span class="muted">${esc(m.description)}</span><div class="menu-card-meta"><span>${steps.length}工程を操作</span><span>${count<part.quantity?'材料不足':job?'設備を使用中':'つくり始める'}</span></div></div></button>`;
  }).join('');
  openSheet(station==='coffee'?'ドリンクを作る':'お料理を作る', `<p class="muted">注文を選ぶと人数分の材料を使います。工程の出来栄えが品質に反映されます。中断した工程は同じ設備から再開できます。</p>${current}${assembly}${s.staff.shift.kitchen && s.minute < 540+s.staff.shiftHours.kitchen*60?`<p class="staff-notice">キッチンのバイト ${s.staff.shift.kitchen}人が出勤。未着手の注文を調理します。</p>`:''}<div class="menu-grid">${html||(!job&&!assembly?'<div class="empty-state"><p>この設備の未着手の注文はありません。</p><span class="caption">お客さまの席で注文を受けましょう。</span></div>':'')}</div><p class="caption">作業に集中している間は店内の時間が止まります。セットは商品ごとに作り、完成品を同じ台で受け取ってそろえます。</p>`, `cooking-${station}`);
}

function showRegister() {
  const customers=sim.state.customers.filter(c=>c.status==='paying');
  openSheet('お会計', `<div class="register-total"><span class="eyebrow">TODAY’S SALES</span><strong>${money(sim.state.totals.revenue)}</strong><span class="muted">本日の会計済み売上</span></div>${customers.length?customers.map(c=>`<div class="checkout-row"><div><span class="status-badge">TABLE ${c.table} / ${c.quantity||1}名</span><h3>${esc(c.name)}さん</h3><p class="muted">${esc(menuInfo(c.menuId).name)} ×${c.quantity||1}</p></div><button class="primary" data-action="checkout" data-id="${c.id}">${money(c.amount??c.unitPrice*(c.quantity||1))} を会計</button></div>`).join(''):'<div class="empty-state"><p>お会計待ちのお客さまはいません。</p><span class="caption">お食事が終わると、こちらで会計できます。</span></div>'}`, 'register');
}

function showCloseConfirm() {
  const outstanding=sim.state.customers.filter(c=>c.status!=='leaving').length;
  openSheet('本日の営業を終了', `<div class="report-heading"><span class="eyebrow">CLOSE THE CAFE</span><h3>暖簾をしまいますか？</h3></div><p>今日の材料原価・家賃・人件費などを計上し、閉店後の経営へ進みます。家賃・給与・ローンの支払いは月末です。</p>${outstanding?`<p class="notice">現在${outstanding}組のお客さまがいます。未会計の商品は売上になりません。</p>`:'<p class="muted">すべてのお客さまをお見送りできています。</p>'}<div class="sheet-actions"><button class="primary" data-action="close-day">閉店して収支を確認</button><button class="secondary" data-action="close">接客に戻る</button>${sim.state.phase==='open'?'<button class="text-button" data-action="last-order">新規入店だけ止める</button>':''}</div>`, 'close-confirm');
}

function showHelp() {
  openSheet('お店のしごと', `<div class="help-steps"><div><span class="step-number">1</span><section><h3>注文を伺う</h3><p>テーブルに近づき、中央の点をお客さまへ。「注文を受ける」でオーダーが入ります。</p></section></div><div><span class="step-number">2</span><section><h3>作って、お届け</h3><p>ドリンク台・調理台で注文を選び、計量・抽出・焼き加減などの工程を操作。出来栄えが品質に反映されます。セットは中の商品をそれぞれ受け取り、そろえて配膳します。</p></section></div><div><span class="step-number">3</span><section><h3>会計と片づけ</h3><p>食後はレジで代金とおつりを確認。退店後はテーブルの汚れを拭き取り、次のお客さまを迎えます。</p></section></div><div><span class="step-number">4</span><section><h3>返済と、明日の準備</h3><p>閉店後は利益・現金・在庫・返済予定を確認します。通常発注は月1回。生鮮品は分納され、不足分は緊急便で追加できます。家賃・給与・ローンは月末に支払います。</p></section></div><div><span class="step-number">5</span><section><h3>店舗を育てる</h3><p>「経営」の「バイト」でホールやキッチンを雇えます。時給と勤務時間に応じた人件費がかかります。24種類のレシピを開発し、名前と価格を決めたオリジナル商品や2〜3種類を組み合わせたセットも作れます。閉店後の調理練習は材料と30分を使い、無料の操作体験では経営データは変わりません。</p></section></div></div><div class="control-guide"><h3>操作方法</h3><p>スマホ：左スティックで移動 / 画面をスワイプして見回す / 操作ボタンをタップ</p><p>PC：W A S D または矢印で移動 / ドラッグで視点変更 / Eで操作 / Escで一時停止</p><p class="caption">注文カードをタップすると、その席の方を向きます。管理画面とミニゲームを開いている間、アプリを離れている間は店内の時間が止まります。ミニゲームを中断しても受理済みの工程は保存されます。</p></div><button class="secondary full-width" data-action="map">店内マップを見る</button>`, 'help');
}

function showMap() {
  openSheet('店内マップ', `<p class="muted">左がキッチン、右が客席です。設備名をタップすると、そちらに視線を向けます。</p><div class="cafe-map"><div class="map-counter"><button data-action="focus" data-id="kitchen">調理台</button><button data-action="focus" data-id="coffee">ドリンク台</button><button data-action="focus" data-id="register">レジ</button><button data-action="focus" data-id="sink">シンク</button></div><div class="map-tables">${[1,2,3,4,5,6].map(i=>SHOP_SIZES[sim.state.shop.sizeId].tableIds.includes(i)?`<button data-action="focus" data-id="table-${i}"><span>TABLE</span><strong>${i}</strong></button>`:'<span class="map-closed-area">拡張用<br>スペース</span>').join('')}</div><button class="map-storage" data-action="focus" data-id="storage">食材ストック</button><button class="map-entry" data-action="focus" data-id="door">入口</button></div><p class="caption">タップで移動はしません。左スティックで店内を歩きましょう。</p>`, 'map');
}

function showPause() {
  openSheet('ひとやすみ', `<div class="pause-title"><span class="eyebrow">TAKE A COFFEE BREAK</span><h3>お店の時間は止まっています。</h3><p class="muted">${sim.state.day}日目 · ${money(sim.state.cash)}</p></div><div class="settings-list"><label class="setting-row"><span>画質</span><select id="qualitySelect"><option value="standard" ${settings.quality==='standard'?'selected':''}>標準</option><option value="low" ${settings.quality==='low'?'selected':''}>軽量</option></select></label><label class="setting-row"><span>視点の感度</span><input id="sensitivityInput" type="range" min="0.5" max="1.8" step="0.1" value="${settings.sensitivity}"></label></div><div class="sheet-actions"><button class="primary" data-action="close">お店に戻る</button><button class="secondary" data-action="help">遊び方</button><button class="secondary" data-action="export-save">セーブを書き出す</button><label class="secondary file-label">セーブを読み込む<input id="importSave" type="file" accept=".json,application/json" hidden></label><button class="text-button" data-action="reset-confirm">新しくはじめる</button></div><p class="caption">進行状況はこのブラウザに自動保存されます。別の端末へ移すときはセーブファイルをお使いください。</p>`, 'pause');
  save();
}

function exportLegacySave() {
  if(!legacySave)return;
  const url=URL.createObjectURL(new Blob([legacySave],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='komorebi-legacy-save.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);toast('旧セーブを書き出しました。保管済みデータはそのまま残っています。');
}

function exportSave() {
  const blob = new Blob([sim.serialize()],{type:'application/json'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href=url; link.download=`komorebi-day${sim.state.day}.json`; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast('セーブファイルを書き出しました。');
}

document.addEventListener('click', (event) => {
  if (miniGames.isOpen()) return;
  const button=event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const {action,id,tab}=button.dataset;
  if (management.handleAction(button)) return;
  if (action==='close') closeSheet();
  else if(action==='focus') {closeSheet();navigationId=id;world.focus(id);toast(id.startsWith('table-')?`テーブル${id.slice(6)}の方を向きました。左スティックで近づきましょう。`:'設備の方を向きました。左スティックで近づきましょう。');}
  else if(action==='cook') startManualCooking(id,Number(button.dataset.quantity)||null,button.dataset.customer||null,button.dataset.preparation||null);
  else if(action==='resume-craft') resumeCraft(id);
  else if(action==='cancel-craft-confirm') {
    openSheet('調理を中止する',`<p>この仕込みを廃棄します。使った材料は戻りません。注文は残るため、材料があれば最初から作り直せます。</p><div class="sheet-actions"><button class="danger" data-action="cancel-craft" data-id="${esc(id)}">仕込みを廃棄する</button><button class="secondary" data-action="show-cooking" data-id="${esc(id)}">調理の画面に戻る</button></div>`,'cancel-craft');
  }
  else if(action==='cancel-craft') {if(act(sim.cancelCraft(id)))showCooking(id);}
  else if(action==='show-cooking') showCooking(id);
  else if(action==='collect-dish') {if(act(sim.collectDish(id),'ready'))closeSheet();}
  else if(action==='assemble-order') {if(act(sim.assembleOrder(id),'ready'))closeSheet();}
  else if(action==='checkout') openServiceTask('checkout',id);
  else if(action==='decline') { if(act(sim.declineOrder(id)))closeSheet(); }
  else if(action==='discard') {act(sim.discardHand());closeSheet();}
  else if(action==='next-day') {if(act(sim.nextDay(),'arrive')){management.resetCart();showManagement('today');toast(`おはようございます。${sim.state.date}。納品と在庫を確認しましょう。`);}}
  else if(action==='open-day') {if(act(sim.openDay(),'arrive'))closeSheet();}
  else if(action==='close-confirm')showCloseConfirm();
  else if(action==='close-day') {if(act(sim.closeDay(),'ready'))showManagement('summary');}
  else if(action==='last-order') {if(act(sim.requestClosing()))closeSheet();}
  else if(action==='help')showHelp();
  else if(action==='orders')showOrders();
  else if(action==='map')showMap();
  else if(action==='export-save')exportSave();
  else if(action==='reset-confirm')openSheet('新しいお店をはじめる','<p>新しい店舗と開業ローンを選びます。最後に契約を確定すると、現在の進行状況が置き換わります。残しておきたい場合は、先にセーブを書き出してください。</p><div class="sheet-actions"><button class="secondary" data-action="close">戻る</button><button class="primary" data-action="reset">店舗選びへ</button></div>','reset');
  else if(action==='reset')showOpening(0,true);
  else if(action==='export-legacy')exportLegacySave();
});

document.addEventListener('change', async(event)=>{
  if (miniGames.isOpen()) return;
  if(management.handleChange(event.target))return;
  if(event.target.id==='qualitySelect'){settings.quality=event.target.value;world.setQuality(settings.quality);save();}
  if(event.target.id==='sensitivityInput'){settings.sensitivity=Number(event.target.value);save();}
  if(event.target.id==='importSave'&&event.target.files[0]){
    try {
      const file=event.target.files[0];if(file.size>1000000)throw new Error('too big');
      const raw=await file.text();
      const parsed=JSON.parse(raw);
      if(![3,4].includes(parsed.version)) { toast('旧モデルのセーブは読み込めません。価格と会計の仕組みが変わったため、新しい開業が必要です。現在のお店は変更していません。',false);return; }
      const candidate=new CafeSimulation(raw);
      sim=candidate;started=true;management.resetCart();navigationId=null;readyStations=new Set();previousCustomers=new Set(sim.state.customers.map(c=>c.id));previousPhase=sim.state.phase;Object.assign(world.player,WORLD_LAYOUT.start);$('introOverlay').hidden=true;closeSheet();syncWorld();save();renderHUD();toast('セーブデータを読み込みました。');
    }catch{toast('このセーブファイルは読み込めません。現在のお店は変更していません。',false);}
  }
});

$('startButton').addEventListener('click',()=>{
  showOpening(0,true);
});
$('continueButton').hidden=!savedGame;
if(savedGame)$('startButton').textContent='新しくはじめる';
if(legacySave){const note=document.createElement('div');note.className='legacy-save-notice';note.innerHTML='<p>'+ (savedGame?'初期版のセーブも別に保管しています。現在のお店は「つづきから遊ぶ」で再開できます。':'初期版のセーブを保管しています。新しい経営モデルで開業してください。') +'</p><button class="text-button" data-action="export-legacy">旧セーブを書き出す</button>';$('introOverlay').querySelector('.intro-actions').after(note);}
$('continueButton').addEventListener('click',()=>beginGame(true));
$('interactButton').addEventListener('click',interact);
$('closeSheet').addEventListener('click',closeSheet);
$('sheetOverlay').addEventListener('click',(e)=>{if(e.target===$('sheetOverlay'))closeSheet();});
function showOrders(){openSheet('オーダーブック',`<p class="muted">カードをタップすると席の方を向きます。</p><div class="full-order-list">${orderCards(true)}</div><button class="secondary full-width" data-action="map">店内マップ</button>`,'orders');}
$('ordersButton').addEventListener('click',showOrders);
$('inventoryButton').addEventListener('click',showInventory);
$('managementButton').addEventListener('click',()=>showManagement(sim.state.phase==='closed'?'summary':'today'));
$('helpButton').addEventListener('click',showHelp);
$('pauseButton').addEventListener('click',showPause);
$('soundButton').addEventListener('click',()=>{settings.sound=!settings.sound;save();renderHUD();sound();toast(settings.sound?'効果音をオンにしました':'効果音をオフにしました');});
$('phaseLabel').setAttribute('role','button');$('phaseLabel').tabIndex=0;$('phaseLabel').setAttribute('aria-label','営業時間を管理');
$('phaseLabel').addEventListener('click',phaseAction);
$('phaseLabel').addEventListener('keydown',(e)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();phaseAction();}});

const joystick=$('joystick');
function stickMove(e){
  const rect=joystick.getBoundingClientRect();
  const radius=rect.width*0.33;
  let x=(e.clientX-rect.left-rect.width/2)/radius,y=(e.clientY-rect.top-rect.height/2)/radius;
  const length=Math.hypot(x,y);if(length>1){x/=length;y/=length;}
  stick={x,y};$('joystickKnob').style.transform=`translate(calc(-50% + ${x*radius}px), calc(-50% + ${y*radius}px))`;
}
joystick.addEventListener('pointerdown',(e)=>{if(!started||sheetKind||miniGames.isOpen())return;e.preventDefault();joystickPointer=e.pointerId;joystick.setPointerCapture(e.pointerId);stickMove(e);});
joystick.addEventListener('pointermove',(e)=>{if(e.pointerId===joystickPointer){e.preventDefault();stickMove(e);}});
for(const name of ['pointerup','pointercancel','lostpointercapture'])joystick.addEventListener(name,(e)=>{if(e.pointerId===joystickPointer){joystickPointer=null;stick={x:0,y:0};$('joystickKnob').style.transform='translate(-50%, -50%)';}});
$('world').addEventListener('pointerdown',(e)=>{if(!started||sheetKind||miniGames.isOpen()||lookPointer!==null)return;e.preventDefault();lookPointer=e.pointerId;lookLast={x:e.clientX,y:e.clientY};$('world').setPointerCapture(e.pointerId);});
$('world').addEventListener('pointermove',(e)=>{if(e.pointerId!==lookPointer)return;world.look((e.clientX-lookLast.x)*settings.sensitivity,(e.clientY-lookLast.y)*settings.sensitivity);lookLast={x:e.clientX,y:e.clientY};});
for(const name of ['pointerup','pointercancel','lostpointercapture'])$('world').addEventListener(name,(e)=>{if(e.pointerId===lookPointer)lookPointer=null;});
window.addEventListener('keydown',(e)=>{
  if(miniGames.isOpen())return;
  if(['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))return;
  if(e.key==='Escape'){e.preventDefault();sheetKind?closeSheet():started&&showPause();return;}
  if(!started||sheetKind||miniGames.isOpen())return;
  const key=e.key.toLowerCase();
  if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','e',' '].includes(key))e.preventDefault();
  keys.add(key);if(key==='e'&&!e.repeat)interact();
});
window.addEventListener('keyup',(e)=>keys.delete(e.key.toLowerCase()));
window.addEventListener('blur',()=>{stopInput();save();});
document.addEventListener('visibilitychange',()=>{stopInput();save();lastFrame=performance.now();});
window.addEventListener('pagehide',save);
window.addEventListener('contextmenu',(e)=>{if(e.target===$('world')||e.target.closest('#joystick'))e.preventDefault();});

function frame(now){
  const dt=Math.min(Math.max(0,(now-lastFrame)/1000),0.25);lastFrame=now;
  if(document.hidden){requestAnimationFrame(frame);return;}
  if(started&&!sheetKind&&!miniGames.isOpen()){
    const forward=-stick.y+(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0);
    const strafe=stick.x+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0);
    world.move(forward,strafe,dt);
    const step = sim.tick(dt);
    for(const event of step.events || []) {
      if(event.type==='customerLost')toast(event.message || 'お待たせしてしまい、お客さまが帰られました。', false);
      if(event.type==='staffAction'){if(event.message)toast(event.message);save();}
    }
    const ids=new Set(sim.state.customers.map(c=>c.id));
    for(const id of ids)if(!previousCustomers.has(id)){sound('arrive');const c=sim.state.customers.find(c=>c.id===id);toast(`${c.name}さん ${c.quantity||1}名がご来店。テーブル${c.table}へ。`);}
    previousCustomers=ids;
    const ready=new Set(Object.entries(sim.state.jobs).filter(([,j])=>j?.ready).map(([key])=>key));
    for(const station of ready)if(!readyStations.has(station)){sound('ready');toast(`${menuInfo(sim.state.jobs[station].menuId)?.name}ができました。受け取りましょう。`);}
    readyStations=ready;
    if(sim.state.phase==='closing'&&previousPhase!=='closing')toast(`${sim.state.minute>=1080?'18時です。':''}新しいお客さまの入店を止めました。残りのお会計を済ませましょう。`);
    previousPhase=sim.state.phase;
    if(sim.state.phase==='closing'&&!sim.state.customers.some(c=>c.status!=='leaving')){sim.closeDay();save();showManagement('summary');}
    saveAccumulator+=dt;if(saveAccumulator>8){saveAccumulator=0;save();}
  }
  const visualState=started?sim.state:{...sim.state,customers:[{id:'demo-a',table:1,status:'eating',menuId:'latte',name:'ナオ'},{id:'demo-b',table:3,status:'eating',menuId:'coffee',name:'ハル'}]};
  world.update(sheetKind||miniGames.isOpen()?0:dt,visualState);
  hudAccumulator+=dt;if(hudAccumulator>0.14){hudAccumulator=0;renderHUD();}
  requestAnimationFrame(frame);
}

try {
  world=createCafeWorld({canvas:$('world'),onError:(message)=>toast(message,false)});
  world.setMenuCatalog(sim.getMenuCatalog());
  world.setQuality(settings.quality);
  const resize=()=>world.resize(window.innerWidth,window.innerHeight);
  window.addEventListener('resize',resize);window.visualViewport?.addEventListener('resize',resize);resize();
  $('loadingScreen').hidden=true;
  renderHUD();lastFrame=performance.now();requestAnimationFrame(frame);
} catch(error) {
  console.error('Cafe initialization failed',error);
  $('loadingScreen').hidden=true;$('introOverlay').hidden=true;$('errorScreen').hidden=false;
  $('errorScreen').innerHTML='<div class="error-content"><h1>3D画面を開けませんでした</h1><p>ブラウザの3D描画が利用できません。SafariまたはChromeを更新して、もう一度お試しください。</p><button class="primary" onclick="location.reload()">もう一度読み込む</button></div>';
}
