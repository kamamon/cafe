import { CafeSimulation, INGREDIENTS, MENU, SHOP_SIZES, STAFF_ROLES, quoteOpening } from './simulation.js';
import { createCafeWorld, WORLD_LAYOUT } from './world.js';

const $ = (id) => document.getElementById(id);
const money = (n) => `¥${Math.round(Number(n) || 0).toLocaleString('ja-JP')}`;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const SAVE_KEY = 'komorebi.cafe.save.v1';
const SETTINGS_KEY = 'komorebi.cafe.settings.v1';
const MENU_BY_ID = Object.fromEntries(MENU.map((m) => [m.id, m]));
const PHASE_NAMES = { prep:'開店準備', open:'営業中', closing:'ラストオーダー', closed:'本日の営業終了' };
const STATUS_NAMES = { arriving:'ご来店', waiting:'注文待ち', ordered:'調理待ち', eating:'お食事中', paying:'お会計', leaving:'お帰り' };
let settings = { sound:true, quality:'standard', sensitivity:1 };
let savedGame = null;
let saveWarningShown = false;
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) { new CafeSimulation(raw); savedGame = raw; }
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
let cart = {};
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
let openingSize = 'small';
let lookLast = { x:0, y:0 };
let stick = { x:0, y:0 };
const keys = new Set();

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
  if (result.ok) save();
  renderHUD();
  return result.ok;
}

function stopInput() {
  keys.clear(); stick = { x:0, y:0 }; joystickPointer = null; lookPointer = null;
  $('joystickKnob').style.transform = 'translate(-50%, -50%)';
}

function openSheet(title, html, kind = 'generic') {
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
  const m = MENU_BY_ID[id];
  const marks = {coffee:'COFFEE',latte:'LATTE',matcha:'MATCHA',toast:'TOAST',sandwich:'SAND',cake:'CAKE'};
  return `<span class="dish-art dish-${esc(id)}" aria-hidden="true"><span class="dish-shape"></span><small>${marks[id] || esc(m?.station === 'coffee' ? 'DRINK' : 'FOOD')}</small></span>`;
}

function phaseAction() {
  if (!started) return;
  if (sim.state.phase === 'prep') {
    if (act(sim.openDay(), 'arrive')) closeSheet();
  } else if (sim.state.phase === 'closed') showManagement('summary');
  else showManagement('today');
}

function beginGame(resume = false, sizeId = openingSize) {
  if (resume && savedGame) {
    try { sim = new CafeSimulation(savedGame); } catch { toast('保存データを読み込めませんでした。新しくはじめる場合は開業プランを選んでください。', false); return; }
  } else { sim = new CafeSimulation(null, { sizeId }); cart = {}; Object.assign(world.player,WORLD_LAYOUT.start); }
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
    toast('設備を購入しました。食材とバイトを確認したら、最初の営業をはじめましょう。');
  } else {
    toast(`${sim.state.day}日目のお店に戻りました。`);
    if (sim.state.phase === 'closed') showManagement('summary');
  }
  save(); renderHUD();
}

function showOpening(sizeId = openingSize, review = false) {
  openingSize = SHOP_SIZES[sizeId] ? sizeId : 'small';
  const plan = SHOP_SIZES[openingSize];
  const q = quoteOpening(openingSize);
  if (!review) {
    const descriptions = { small:'まずは自分のペースで、少ない固定費から。', medium:'客席と働きやすさを、ちょうどよく。', large:'たくさんのお客さまを迎える、広いお店。' };
    const cards = Object.entries(SHOP_SIZES).map(([id, p]) => `<button class="opening-plan ${id===openingSize?'is-selected':''}" data-action="opening-size" data-id="${id}" aria-pressed="${id===openingSize}"><span class="plan-top"><strong>${esc(p.name)}</strong><span class="plan-capacity">${p.tableIds.length}卓・${p.tableIds.length*2}席</span></span><span class="plan-description">${descriptions[id]}</span><span class="plan-bottom"><span>開業費 ${money(p.equipmentCost+p.fitoutCost)}</span><span>固定費 ${money(p.dailyExpense)}/日</span></span></button>`).join('');
    openSheet('はじめのお店を選ぶ', `<div class="opening-intro"><span class="eyebrow">YOUR FIRST CAFE · 1 / 2</span><h3>どんなお店から、はじめよう。</h3><p>設備と内装をそろえ、ローンを返しながらお店を育てます。営業を続けて資金を貯めれば、あとから拡張できます。</p></div><div class="opening-plans">${cards}</div><p class="caption">どのプランも運転資金 ${money(q.workingCash)} を手元に残します。小さなお店はバイト1人まで、ほかのお店は2人まで雇えます。</p><div class="sheet-actions"><button class="primary" data-action="opening-review">開業費とローンを確認</button><button class="secondary" data-action="close">戻る</button></div>`, 'opening');
    return;
  }
  const firstInterest = Math.ceil(q.loanPrincipal*q.interestRate);
  openSheet('開業資金とローン', `<div class="opening-intro"><span class="eyebrow">YOUR FIRST CAFE · 2 / 2</span><h3>${esc(plan.name)}を開業する。</h3><p>${plan.tableIds.length}卓・${plan.tableIds.length*2}席。ドリンク設備・調理設備・客席家具を購入します。</p></div><div class="ledger opening-ledger"><div><span>設備一式の購入</span><strong>${money(q.equipmentCost)}</strong></div><div><span>内装・開店準備</span><strong>${money(q.fitoutCost)}</strong></div><div class="ledger-total"><span>開業費の合計</span><strong>${money(q.totalCost)}</strong></div><div><span>自己資金からの出資</span><strong>${money(q.investment)}</strong></div></div><div class="finance-hero"><span>今回組む開業ローン</span><strong>${money(q.loanPrincipal)}</strong><p>毎営業日の閉店時に<br>元金 ${money(q.dailyPrincipal)} ＋ 残元金の利息0.1%を返済</p></div><div class="ledger"><div><span>自己資金</span><strong>${money(q.ownCapital)}</strong></div><div><span>開業後の残金</span><strong>${money(q.workingCash)}</strong></div><div><span>1日目の返済予定</span><strong>${money(q.dailyPrincipal+firstInterest)}</strong></div><div><span>1日ごとの固定費</span><strong>${money(q.dailyExpense)}</strong></div></div><p class="caption">返済は初日の閉店から始まります。バイトの採用費と日給、食材の仕入れ代は別にかかります。利率はゲーム内の1営業日あたりの設定です。</p>${savedGame?'<p class="notice">契約を確定すると、保存済みのお店をこの新しいデータで置き換えます。</p>':''}<div class="sheet-actions"><button class="primary" data-action="opening-confirm">設備を購入して開業する</button><button class="secondary" data-action="opening-plans">店舗を選び直す</button></div>`, 'opening-review');
}

function orderCards(full = false) {
  const customers = sim.state.customers.filter((c) => c.status !== 'leaving');
  if (!customers.length) return `<div class="empty-state compact"><span class="caption">${sim.state.phase === 'prep' ? 'READY TO OPEN' : 'A MOMENT OF CALM'}</span><p>${sim.state.phase === 'prep' ? '仕入れを確認して開店しましょう。' : sim.state.phase === 'closed' ? 'おつかれさまでした。' : '次のお客さまを待っています。'}</p></div>`;
  const priority={paying:0,waiting:1,ordered:2,arriving:3,eating:4};
  const shown=full?customers:[...customers].sort((a,b)=>priority[a.status]-priority[b.status]).slice(0,2);
  const cards=shown.map((c) => {
    const known = !['arriving','waiting'].includes(c.status);
    const menu = MENU_BY_ID[c.menuId];
    const waiting = ['waiting','ordered'].includes(c.status);
    const percent = Math.max(0, Math.min(100, (c.waitRemaining / c.waitTotal) * 100));
    return `<button class="order-card ${c.status === 'paying' ? 'is-paying' : ''}" data-action="focus" data-id="table-${c.table}" aria-label="テーブル${c.table}に視線を向ける"><div class="order-card-top"><span class="table-number">T${c.table}</span><span class="order-status status-${c.status}">${STATUS_NAMES[c.status]}</span>${full ? `<span class="caption">${esc(c.name)}</span>` : ''}</div><strong>${known ? esc(menu?.name || 'お料理') : c.status === 'arriving' ? 'いらっしゃいませ' : 'ご注文を伺う'}</strong>${waiting ? `<div class="progress-track patience" aria-label="お客様の待ち時間"><span class="progress-fill ${percent < 25 ? 'is-low' : ''}" style="width:${percent.toFixed(0)}%"></span></div>` : ''}${full && known ? `<span class="caption">${money(menu?.price)} · ${c.status === 'paying' ? 'レジで会計してください' : c.status === 'ordered' ? '商品を作って席へお届け' : 'タップでテーブルの方を向く'}</span>` : ''}</button>`;
  }).join('');
  return cards+(!full&&customers.length>2?`<button class="more-orders" data-action="orders">ほか ${customers.length-2} 組 · 注文一覧を開く</button>`:'');
}

function tutorialText() {
  const s = sim.state;
  if (s.phase === 'closed') return '営業終了。収支を振り返り、明日の食材を発注しましょう。';
  if (s.phase === 'prep') return '準備ができたら、上の「開店準備」をタップして開店。';
  if (s.hand) {
    const c = s.customers.find((c) => c.status === 'ordered' && c.menuId === s.hand.menuId);
    return c ? `トレーの商品をテーブル${c.table}へ。席に近づいて「配膳する」。` : 'トレーに商品があります。注文を確認するかシンクで片づけましょう。';
  }
  if (Object.values(s.jobs).some((j) => j?.ready)) return 'お料理が完成しました。作った台へ戻って受け取りましょう。';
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
  return `${label}まで ${distance.toFixed(1)}m · 家具をよけて近づきましょう。`;
}

function renderHUD() {
  const s = sim.state;
  $('dayValue').textContent = String(s.day).padStart(2, '0');
  const min = Math.floor(s.minute);
  $('timeValue').textContent = `${String(Math.floor(min / 60)).padStart(2,'0')}:${String(min % 60).padStart(2,'0')}`;
  $('phaseLabel').textContent = PHASE_NAMES[s.phase];
  $('cashValue').textContent = money(s.cash);
  $('salesValue').textContent = money(s.totals.revenue + s.totals.tips);
  $('ratingValue').textContent = Number(s.reputation).toFixed(1);
  const loanOutstanding = s.loan.balance + s.loan.interestDue;
  $('loanStatus').textContent = loanOutstanding ? `借入 ${money(loanOutstanding)}` : s.loan.originalPrincipal ? 'ローン完済' : '借入なし';
  $('loanStatus').classList.toggle('has-arrears', s.loan.principalArrears > 0 || s.loan.interestDue > 0);
  $('loanStatus').setAttribute('aria-label', `ローン管理。残元金${money(s.loan.balance)}、未払い利息${money(s.loan.interestDue)}`);
  $('dayProgress').style.width = `${Math.max(0,Math.min(100,(s.minute - 540) / 540 * 100))}%`;
  const orderMarkup = orderCards();
  if (orderMarkup !== currentOrderMarkup) { $('orderList').innerHTML = orderMarkup; currentOrderMarkup = orderMarkup; }
  $('handInfo').hidden = !s.hand;
  if (s.hand) $('handInfo').innerHTML = `<span class="held-dot"></span><span>トレー</span><strong>${esc(MENU_BY_ID[s.hand.menuId]?.name || '商品')}</strong>`;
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
    if (c.status === 'ordered') return {name:`テーブル ${t.tableId}`, hint:`ご注文：${MENU_BY_ID[c.menuId]?.name}`,action:s.hand ? '配膳する' : '注文を確認'};
    if (c.status === 'eating') return {name:`テーブル ${t.tableId}`,hint:'ゆっくりくつろいでいただいています',action:'お食事中',disabled:true};
    if (c.status === 'paying') return {name:`テーブル ${t.tableId}`,hint:'お会計の準備ができました。レジへ向かいましょう',action:'レジの方を向く'};
  }
  if (t.type === 'coffee' || t.type === 'kitchen') {
    const job = s.jobs[t.type];
    if (job?.ready) return {name:t.label, hint:`${MENU_BY_ID[job.menuId]?.name}ができました`,action:'トレーにのせる'};
    if (job) return {name:t.label,hint:`${MENU_BY_ID[job.menuId]?.name} · あと${Math.ceil(job.remaining)}秒`,action:'調理中',disabled:true};
    return {name:t.label,hint:t.type === 'coffee' ? '豆を挽いて、一杯ずつ丁寧に。' : '焼きたての軽食と、手作りのおやつ。',action:'メニューを選ぶ'};
  }
  if (t.type === 'register') { const count = s.customers.filter(c=>c.status==='paying').length; return {name:'レジ',hint:count ? `${count}組のお会計をお待ちしています` : '売上とお会計を確認できます',action:count?'お会計する':'レジを確認'}; }
  if (t.type === 'storage') return {name:'食材ストック',hint:'在庫数と、明日の仕入れを確認',action:'在庫を見る'};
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
  if (!started || sheetKind) return;
  const t = world.getTarget();
  if (!t) return;
  const s = sim.state;
  if (t.type === 'table') {
    const c = s.customers.find((c) => c.table === t.tableId && c.status !== 'leaving');
    if (!c) { if (s.dirtyTables.includes(t.tableId)) act(sim.cleanTable(t.tableId)); return; }
    if (c.status === 'waiting') {
      if (act(sim.takeOrder(c.id), 'arrive')) { toast(`テーブル${c.table}：${MENU_BY_ID[c.menuId]?.name}をお願いします。`); }
    } else if (c.status === 'ordered') {
      if (s.hand) act(sim.serve(c.id), 'ready');
      else showOrderDetail(c.id);
    } else if (c.status === 'paying') { world.focus('register'); toast('カウンターのレジへ移動してお会計してください。'); }
  } else if (t.type === 'coffee' || t.type === 'kitchen') {
    if (s.jobs[t.type]?.ready) act(sim.collectDish(t.type), 'ready');
    else if (!s.jobs[t.type]) showCooking(t.type);
  } else if (t.type === 'register') showRegister();
  else if (t.type === 'storage') showInventory();
  else if (t.type === 'sink' && s.hand) openSheet('トレーを片づける', `<p>${esc(MENU_BY_ID[s.hand.menuId]?.name)}を廃棄します。使用した材料は戻りません。</p><div class="sheet-actions"><button class="secondary" data-action="close">戻る</button><button class="danger" data-action="discard">廃棄する</button></div>`, 'discard');
  else if (t.type === 'door') phaseAction();
}

function showOrderDetail(id) {
  const c = sim.state.customers.find((c) => c.id === id);
  if (!c) return;
  const m = MENU_BY_ID[c.menuId];
  const needed = Object.entries(m.recipe).map(([key, amount]) => `${INGREDIENTS[key].name} ${amount}${INGREDIENTS[key].unit}`).join(' / ');
  openSheet(`テーブル ${c.table} のご注文`, `<div class="order-detail">${menuMark(m.id)}<span class="eyebrow">${esc(c.name)}さんのオーダー</span><h3>${esc(m.name)}</h3><p class="muted">${esc(m.description || '')}</p><strong class="amount">${money(m.price)}</strong><p class="caption">材料：${esc(needed)}</p><p>${m.station==='coffee'?'ドリンク台':'調理台'}で作り、トレーにのせてこの席にお届けします。</p></div><div class="sheet-actions"><button class="primary" data-action="focus" data-id="${m.station}">${m.station==='coffee'?'ドリンク台':'調理台'}の方を向く</button>${sim.availableServings(m.id)===0 ? `<button class="secondary" data-action="decline" data-id="${c.id}">品切れをお伝えする</button>` : ''}</div>`, 'order');
}

function showCooking(station) {
  const orders = sim.state.customers.filter((c) => c.status === 'ordered');
  const html = MENU.filter((m) => m.station === station).map((m) => {
    const count = sim.availableServings(m.id);
    const requested = orders.filter((c)=>c.menuId===m.id);
    return `<button class="menu-card ${requested.length?'is-requested':''}" data-action="cook" data-id="${m.id}" ${count===0 || !['open','closing'].includes(sim.state.phase) ? 'disabled':''}>${menuMark(m.id)}<div class="menu-card-content">${requested.length?`<span class="status-badge">T${requested.map(c=>c.table).join('・T')} ご注文</span>`:''}<strong>${esc(m.name)}</strong><span class="muted">${esc(m.description||'')}</span><div class="menu-card-meta"><span>${money(m.price)}</span><span>${sim.getCookingDuration(m.id)}秒 · ${count > 0 ? `あと${count}食` : '品切れ'}</span></div></div></button>`;
  }).join('');
  openSheet(station==='coffee'?'ドリンクを作る':'お料理を作る', `<p class="muted">メニューを選ぶと材料を使って調理を始めます。完成したら、ここで受け取ってください。</p>${sim.state.staff.shift.kitchen?'<p class="staff-notice">キッチンのバイトが補助中。調理時間が25%短くなっています。</p>':''}<div class="menu-grid">${html}</div><p class="caption">調理中も別の設備を使えます。トレーには1品ずつのせられます。</p>`, `cooking-${station}`);
}

function showRegister() {
  const customers = sim.state.customers.filter((c)=>c.status==='paying');
  openSheet('お会計', `<div class="register-total"><span class="eyebrow">TODAY’S SALES</span><strong>${money(sim.state.totals.revenue + sim.state.totals.tips)}</strong><span class="muted">本日の会計済み売上・チップ</span></div>${customers.length?customers.map(c=>`<div class="checkout-row"><div><span class="status-badge">TABLE ${c.table}</span><h3>${esc(c.name)}さん</h3><p class="muted">${esc(MENU_BY_ID[c.menuId]?.name)}</p></div><button class="primary" data-action="checkout" data-id="${c.id}">${money(MENU_BY_ID[c.menuId]?.price)} を会計</button></div>`).join(''):'<div class="empty-state"><p>お会計待ちのお客さまはいません。</p><span class="caption">お食事が終わると、こちらで会計できます。</span></div>'}`, 'register');
}

function managementTabs(active) {
  const tabs=[['today','収支'],['loan','返済'],['shop','店舗'],['staff','バイト'],['stock','在庫'],['purchase','発注'],['history','履歴']];
  return `<nav class="sheet-tabs" aria-label="経営メニュー。横にスクロールできます">${tabs.map(([id,label])=>{const selected=id===active||(id==='today'&&active==='summary');return `<button class="sheet-tab ${selected?'active':''}" data-action="${id==='stock'?'inventory':id==='purchase'?'purchase':'management'}" data-tab="${id==='today'&&sim.state.phase==='closed'?'summary':id}" ${selected?'aria-current="page"':''}>${label}</button>`;}).join('')}</nav>`;
}

function showInventory() {
  const s=sim.state;
  const rows = Object.entries(INGREDIENTS).map(([id,i])=>{
    const low = s.inventory[id] < i.pack;
    const incoming = s.pendingDelivery[id] || 0;
    return `<div class="inventory-row"><div><strong>${esc(i.name)}</strong><span class="caption">${incoming?`翌朝 +${incoming}${esc(i.unit)}`:low?'少なくなっています':'ストックあり'}</span></div><div class="stock-count ${low?'low-stock':''}">${s.inventory[id]}<small>${esc(i.unit)}</small></div></div>`;
  }).join('');
  openSheet('食材の在庫', `${managementTabs('stock')}<p class="muted">材料は調理を始めたときに減ります。注文した食材は翌朝に届きます。</p><div class="inventory-list">${rows}</div><div class="sheet-actions"><button class="primary" data-action="purchase">仕入れを計画する</button></div>`, 'inventory');
}

function stat(label, value, className = '') { return `<div class="summary-stat ${className}"><span>${label}</span><strong>${value}</strong></div>`; }

function financeProjection() {
  const f=sim.getFinanceOverview();
  return `<div class="cost-forecast"><div><span>${sim.state.phase==='closed'?'次の営業日の支払い目安':'閉店時の支払い目安'}</span><strong>${money(f.estimatedDailyOutflow)}</strong></div><p>固定費 ${money(f.dailyExpense)} / 人件費 ${money(f.dailyWages)} / 返済 ${money(f.estimatedDailyPayment)}${sim.state.debt?` / 未払い営業費用 ${money(sim.state.debt)}`:''}</p></div>`;
}

function showManagement(tab = 'today') {
  if (tab==='loan') { showLoan(); return; }
  if (tab==='shop') { showShop(); return; }
  if (tab==='staff') { showStaff(); return; }
  const s = sim.state;
  const a = sim.getSummary();
  const recovery = sim.getRecoveryStatus();
  if (tab === 'history') {
    const history = s.history || [];
    openSheet('お店の営業記録', `${managementTabs('history')}${history.length?`<div class="history-list">${[...history].reverse().map(h=>`<div class="history-row"><div><strong>${h.day}日目</strong><span class="caption">${h.paid??h.served}組のお会計</span><span class="caption">借入残高 ${money(h.loanBalance??0)}</span></div><div><strong>${money(h.sales ?? h.revenue + h.tips)}</strong><span class="caption">純利益 ${money(h.netProfit??h.operatingProfit)}</span><span class="caption">返済 ${money(h.loanPaid??0)}</span></div></div>`).join('')}</div>`:'<div class="empty-state"><p>最初の1日を、ここから。</p><span class="caption">閉店すると収支と返済の記録が残ります。</span></div>'}`, 'history'); return;
  }
  const closed=s.phase==='closed';
  const note = closed ? '今日の利益と、返済の進み具合。' : s.phase==='prep' ? '支払いを見据えて、新しい一日を。' : '一杯ずつの売上が、お店の明日をつくります。';
  const actions = recovery.stranded ? '<p class="notice">食材と仕入れ資金が足りず、営業を続けられません。営業記録を確認し、新しいお店でもう一度挑戦できます。</p><button class="secondary" data-action="export-save">営業記録を保存</button><button class="primary" data-action="reset-confirm">新しいお店に挑戦</button>' : closed ? `<button class="primary" data-action="purchase">明日の食材を発注</button><button class="secondary" data-action="next-day">翌日へ進む</button>` : s.phase==='prep' ? '<button class="primary" data-action="open-day">お店を開ける</button>' : '<button class="secondary" data-action="close-confirm">本日の営業を終了する</button>';
  openSheet(closed?'本日の営業レポート':'お店の経営', `${managementTabs(closed?'summary':'today')}<div class="report-heading"><span class="eyebrow">DAY ${s.day} · ${esc(SHOP_SIZES[s.shop.sizeId].name)}</span><h3>${note}</h3></div><div class="summary-grid">${stat('本日の売上',money(a.sales),'highlight')}${stat('残金',money(a.cash))}${stat('営業利益',money(a.operatingProfit),a.operatingProfit>=0?'positive':'negative')}${stat('利息を引いた純利益',money(a.netProfit),a.netProfit>=0?'positive':'negative')}${stat('本日のローン返済',money(a.loanPaid))}${stat('ローン残元金',money(a.loanBalance))}</div><div class="ledger"><div><span>材料原価</span><strong>${money(a.ingredientCost)}</strong></div><div><span>家賃・光熱費</span><strong>${money(a.rent)}</strong></div><div><span>バイトの人件費</span><strong>${money(a.wages)}</strong></div><div><span>バイトの採用費</span><strong>${money(a.hiringFees)}</strong></div><div><span>本日発生した利息</span><strong>${money(a.interestAccrued)}</strong></div><div><span>返済した元金 / 利息</span><strong>${money(a.loanPrincipalPaid)} / ${money(a.loanInterestPaid)}</strong></div><div><span>食材の仕入支出</span><strong>${money(a.procurement)}</strong></div><div><span>店舗の拡張支出</span><strong>${money(a.capitalSpending)}</strong></div><div><span>残金の増減</span><strong>${a.cashChange>0?'+':''}${money(a.cashChange)}</strong></div><div><span>会計済み / お待たせによる退店</span><strong>${a.paid}組 / ${a.lost}組</strong></div>${a.debt>0?`<div class="negative"><span>未払いの営業費用</span><strong>${money(a.debt)}</strong></div>`:''}${a.loanInterestDue>0||a.loanPrincipalArrears>0?`<div class="negative"><span>返済の不足分</span><strong>${money(a.loanInterestDue+a.loanPrincipalArrears)}</strong></div>`:''}</div><p class="caption">営業利益は売上から材料原価・固定費・人件費・採用費を引いた金額です。純利益はさらに利息を引きます。ローン元金の返済と店舗拡張は残金から支払い、利益の計算には含めません。食材の仕入れと材料原価も二重には計上しません。</p>${financeProjection()}<div class="sheet-actions">${actions}</div>`, closed?'summary':'management');
}

function showLoan() {
  const s=sim.state;
  const l=s.loan;
  const f=sim.getFinanceOverview();
  const total=l.balance+l.interestDue;
  const paidPercent=l.originalPrincipal?Math.min(100,l.totalPrincipalPaid/l.originalPrincipal*100):100;
  const canRepay=f.canManage&&total>0&&s.cash>0;
  openSheet('開業ローンの返済', `${managementTabs('loan')}<div class="finance-hero"><span>${total?'返済を進めて、お店を自分のものに。':l.originalPrincipal?'開業ローンを完済しました。':'開業ローンはありません。'}</span><strong>${money(l.balance)}</strong><p>残りの元金</p><div class="loan-meter" role="progressbar" aria-label="元金の返済率" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(paidPercent)}"><span style="width:${paidPercent}%"></span></div><p>${l.originalPrincipal?`元金を ${Math.floor(paidPercent)}% 返済済み`:'旧データのお店を借入なしで継続しています。'}</p></div><div class="ledger"><div><span>開業時の借入</span><strong>${money(l.originalPrincipal)}</strong></div><div><span>これまで返した元金</span><strong>${money(l.totalPrincipalPaid)}</strong></div><div><span>これまで払った利息</span><strong>${money(l.totalInterestPaid)}</strong></div><div><span>次回の元金返済（通常分）</span><strong>${money(f.dailyPrincipal)}</strong></div><div><span>次回の返済予定</span><strong>${money(f.estimatedDailyPayment)}</strong></div><div><span>未払いの利息</span><strong>${money(l.interestDue)}</strong></div>${l.principalArrears?`<div class="negative"><span>返済予定に足りなかった元金</span><strong>${money(l.principalArrears)}</strong></div>`:''}</div><p class="caption">ゲーム内の1営業日ごとに残元金の0.1%の利息が発生し、閉店時に利息・元金の順に返済します。支払いきれなかった分は翌日以降に繰り越します。元金の不足分は残元金に含まれています。</p>${total?`<div class="budget-panel"><label class="field" for="repaymentAmount">追加で返済する <span class="caption">残金 ${money(s.cash)}</span></label><div class="budget-input-row"><span>¥</span><input id="repaymentAmount" type="number" inputmode="numeric" min="1" max="${Math.min(s.cash,total)}" step="1" value="${Math.min(1000,s.cash,total)}" ${canRepay?'':'disabled'}><button class="secondary" data-action="repay-loan" ${canRepay?'':'disabled'}>返済</button></div><p class="caption">未払い利息、元金の順に充当します。手数料はありません。食材と翌日の支払い分も残しておきましょう。</p></div>`:'<p class="staff-notice">これからの営業では、ローンの利息と定期返済はかかりません。</p>'}${!f.canManage?'<p class="notice">追加返済は開店前と閉店後にできます。</p>':''}${financeProjection()}`, 'loan');
}

function showStaff() {
  const s=sim.state;
  const f=sim.getFinanceOverview();
  const descriptions={hall:'注文を受ける・会計・空席の片づけを、12秒ごとに1つ手伝います。調理と配膳はあなたが担当します。',kitchen:'仕込みと調理を手伝い、ドリンクと料理の調理時間を25%短くします。メニューの選択と受け取りはあなたが担当します。'};
  const cards=Object.entries(STAFF_ROLES).map(([id,r])=>{
    const hired=s.staff.hired[id];
    const canHire=f.canManage&&!hired&&f.staffCount<f.maxStaff&&s.cash>=r.hiringFee;
    const blocked=!f.canManage?'営業中は雇用を変更できません。':!hired&&f.staffCount>=f.maxStaff?'この店舗の雇用枠はいっぱいです。':!hired&&s.cash<r.hiringFee?'採用費を支払う残金が足りません。':'';
    const status=hired?(['open','closing'].includes(s.phase)?'勤務中':s.phase==='closed'?'翌日の勤務予定':'本日の勤務予定'):'募集中';
    return `<section class="staff-card"><div class="staff-card-heading"><span class="staff-role-mark"><svg class="icon" aria-hidden="true"><use href="#${id==='hall'?'icon-receipt':'icon-chef'}"/></svg></span><div><span class="caption">${status}</span><h3>${esc(r.name)}のバイト</h3></div><span class="status-badge ${hired?'staff-hired':''}">${hired?'雇用中':'未雇用'}</span></div><p>${descriptions[id]}</p><div class="staff-costs"><span>採用費 <strong>${money(r.hiringFee)}</strong></span><span>日給 <strong>${money(r.dailyWage)}</strong></span></div>${blocked?`<p class="caption">${blocked}</p>`:''}<button class="${hired?'secondary':'primary'} full-width" data-action="${hired?'dismiss-confirm':'hire-confirm'}" data-id="${id}" ${hired?!f.canManage?'disabled':'':!canHire?'disabled':''}>${hired?'雇用を終了する':`${money(r.hiringFee)} で採用を検討`}</button></section>`;
  }).join('');
  openSheet('バイトの雇用', `${managementTabs('staff')}<div class="staff-heading"><div><span class="eyebrow">YOUR TEAM</span><h3>いっしょに、お店をまわそう。</h3></div><strong>${f.staffCount} / ${f.maxStaff}<small>雇用枠</small></strong></div><p class="muted">採用費は雇うときに支払い、日給は営業した日の閉店時に支払います。各担当は1人ずつ雇えます。</p><div class="staff-list">${cards}</div>${financeProjection()}<p class="caption">開店時にその日の勤務が確定します。早めに閉店しても日給は同じです。閉店後の雇用変更は翌日の勤務に反映されます。</p>`, 'staff');
}

function showStaffConfirm(role, dismiss=false) {
  const r=STAFF_ROLES[role];
  if(!r)return;
  openSheet(dismiss?'バイトの雇用を終了':'バイトを採用する', `<div class="report-heading"><span class="eyebrow">${dismiss?'STAFF CONTRACT':'WELCOME TO THE TEAM'}</span><h3>${esc(r.name)}のバイト</h3></div>${dismiss?'<p>次の営業から勤務しなくなります。採用費の返金はなく、営業済みの日の人件費も変わりません。</p>':`<p>採用費 ${money(r.hiringFee)} を今の残金から支払います。勤務する営業日には、閉店時に日給 ${money(r.dailyWage)} がかかります。</p><div class="ledger"><div><span>現在の残金</span><strong>${money(sim.state.cash)}</strong></div><div><span>採用後の残金</span><strong>${money(sim.state.cash-r.hiringFee)}</strong></div></div>`}<div class="sheet-actions"><button class="primary" data-action="${dismiss?'dismiss-staff':'hire-staff'}" data-id="${role}">${dismiss?'雇用を終了する':`${money(r.hiringFee)} で採用する`}</button><button class="secondary" data-action="management" data-tab="staff">戻る</button></div>`, 'staff-confirm');
}

function showShop() {
  const s=sim.state;
  const f=sim.getFinanceOverview();
  const current=SHOP_SIZES[s.shop.sizeId];
  const cards=Object.entries(SHOP_SIZES).map(([id,p])=>{
    const cost=p.equipmentCost+p.fitoutCost-current.equipmentCost-current.fitoutCost;
    const same=id===s.shop.sizeId;
    const canExpand=f.canManage&&cost>0&&s.cash>=cost;
    return `<section class="shop-card ${same?'is-current':''}"><div class="plan-top"><h3>${esc(p.name)}</h3><span class="status-badge">${same?'現在のお店':`${p.tableIds.length}卓・${p.tableIds.length*2}席`}</span></div><div class="shop-table-diagram" aria-label="${p.tableIds.length}卓の客席">${[1,2,3,4].map(i=>`<span class="${p.tableIds.includes(i)?'active':''}">${p.tableIds.includes(i)?`T${i}`:''}</span>`).join('')}</div><div class="staff-costs"><span>固定費 <strong>${money(p.dailyExpense)}/日</strong></span><span>バイト <strong>${p.maxStaff}人まで</strong></span></div>${same?`<p class="caption">${p.tableIds.length}卓・${p.tableIds.length*2}席で営業中</p>`:cost>0?`<button class="primary full-width" data-action="expand-confirm" data-id="${id}" ${canExpand?'':'disabled'}>${money(cost)} で拡張を検討</button>${!f.canManage?'<p class="caption">拡張は開店前と閉店後に行えます。</p>':s.cash<cost?'<p class="caption">拡張費を支払う残金が足りません。</p>':''}`:'<p class="caption">この規模への縮小はできません。</p>'}</section>`;
  }).join('');
  openSheet('店舗と設備', `${managementTabs('shop')}<p class="muted">客席が増えると、同時に迎えられるお客さまが増えます。設備・内装の差額を支払い、固定費も新しい規模に変わります。</p><div class="shop-list">${cards}</div><p class="caption">拡張費は残金から一括で支払います。開業ローンの残高や定期返済額は変わりません。開業時に購入したドリンク設備・調理設備・客席家具を含むプランです。</p>`, 'shop');
}

function showExpandConfirm(sizeId) {
  const p=SHOP_SIZES[sizeId];
  const current=SHOP_SIZES[sim.state.shop.sizeId];
  if(!p)return;
  const cost=p.equipmentCost+p.fitoutCost-current.equipmentCost-current.fitoutCost;
  openSheet('お店を拡張する', `<div class="report-heading"><span class="eyebrow">A LITTLE MORE ROOM</span><h3>${esc(p.name)}へ。</h3></div><p>客席を${p.tableIds.length}卓に増やし、設備と内装を整えます。</p><div class="ledger"><div><span>今回の拡張費</span><strong>${money(cost)}</strong></div><div><span>拡張後の残金</span><strong>${money(sim.state.cash-cost)}</strong></div><div><span>拡張後の固定費</span><strong>${money(p.dailyExpense)}/日</strong></div><div><span>雇えるバイト</span><strong>${p.maxStaff}人</strong></div></div><p class="caption">費用は今の残金から支払います。現在の開業ローンはそのまま返済を続けます。</p><div class="sheet-actions"><button class="primary" data-action="expand-shop" data-id="${sizeId}">${money(cost)} で拡張する</button><button class="secondary" data-action="management" data-tab="shop">戻る</button></div>`, 'expand-confirm');
}

function showPurchase() {
  const s=sim.state;
  const canOrder=['prep','closed'].includes(s.phase);
  const quote=sim.quoteOrder(cart);
  const rows=Object.entries(INGREDIENTS).map(([id,i])=>{
    const one=sim.quoteOrder({[id]:1});
    const price=one.total ?? i.cost*i.pack;
    return `<div class="purchase-row"><div class="purchase-info"><strong>${esc(i.name)}</strong><span class="caption">${i.pack}${esc(i.unit)} / ${money(price)} · 在庫 ${s.inventory[id]}${esc(i.unit)}</span>${s.pendingDelivery[id]?`<span class="caption">翌朝お届け ${s.pendingDelivery[id]}${esc(i.unit)}</span>`:''}</div><div class="quantity-control"><button data-action="cart-minus" data-id="${id}" aria-label="${esc(i.name)}を1セット減らす" ${(cart[id]||0)===0?'disabled':''}>−</button><output>${cart[id]||0}</output><button data-action="cart-plus" data-id="${id}" aria-label="${esc(i.name)}を1セット増やす" ${!canOrder?'disabled':''}>＋</button></div></div>`;
  }).join('');
  const total=quote.total || 0;
  const remainingBudget=Math.max(0,s.purchaseBudget-s.purchaseSpent);
  const affordable=total<=s.cash&&total<=remainingBudget;
  const purchaseWarning=total>s.cash?'残金が足りません。発注数を減らしてください。':total>remainingBudget?'発注予算を超えています。予算か発注数を見直してください。':'';
  openSheet('明日の仕入れ', `${managementTabs('purchase')}<div class="budget-panel"><label class="field" for="purchaseBudget">本日の発注予算 <span class="caption">残金 ${money(s.cash)}</span></label><div class="budget-input-row"><span>¥</span><input id="purchaseBudget" type="number" inputmode="numeric" min="0" max="9999999" step="100" value="${s.purchaseBudget}" ${!canOrder?'disabled':''}><button class="secondary" data-action="budget" ${!canOrder?'disabled':''}>設定</button></div><p class="caption">予算の使用済み ${money(s.purchaseSpent)} · 残り ${money(Math.max(0,s.purchaseBudget-s.purchaseSpent))}</p></div>${!canOrder?'<p class="notice">発注できるのは開店前と閉店後です。営業中は在庫をご確認ください。</p>':''}<div class="purchase-list">${rows}</div><div class="purchase-total"><span>発注合計</span><strong>${money(total)}</strong></div>${purchaseWarning?`<p class="notice">${esc(purchaseWarning)}</p>`:''}<p class="caption">発注時に支払い、翌日に進むと食材が届きます。一度確定した発注は取り消せません。</p>${financeProjection()}<div class="sheet-actions"><button class="primary" data-action="place-order" ${!canOrder||!quote.ok||!affordable||total<=0?'disabled':''}>${money(total)} で発注する</button>${s.phase==='closed'?'<button class="secondary" data-action="next-day">翌日へ進む</button>':''}</div>`, 'purchase');
}

function showCloseConfirm() {
  const outstanding=sim.state.customers.filter(c=>!['leaving'].includes(c.status)).length;
  openSheet('本日の営業を終了', `<div class="report-heading"><span class="eyebrow">CLOSE THE CAFE</span><h3>暖簾をしまいますか？</h3></div><p>閉店すると家賃・人件費を支払い、ローンを返済して今日の収支をまとめます。</p>${financeProjection()}${outstanding?`<p class="notice">現在${outstanding}組のお客さまがいます。未会計の商品は売上にならず、提供前の注文はキャンセルされます。</p>`:'<p class="muted">すべてのお客さまをお見送りできています。</p>'}<div class="sheet-actions"><button class="primary" data-action="close-day">閉店して収支を確認</button><button class="secondary" data-action="close">接客に戻る</button>${sim.state.phase==='open'?'<button class="text-button" data-action="last-order">新規入店だけ止める</button>':''}</div>`, 'close-confirm');
}

function showHelp() {
  openSheet('お店のしごと', `<div class="help-steps"><div><span class="step-number">1</span><section><h3>注文を伺う</h3><p>テーブルに近づき、中央の点をお客さまへ。「注文を受ける」でオーダーが入ります。</p></section></div><div><span class="step-number">2</span><section><h3>作って、お届け</h3><p>左側のドリンク台・調理台でメニューを選び、完成後に受け取り。トレーにのせて席へ配膳します。</p></section></div><div><span class="step-number">3</span><section><h3>会計と片づけ</h3><p>お食事が終わったらレジで会計。お帰りの後はテーブルの食器を片づけます。</p></section></div><div><span class="step-number">4</span><section><h3>返済と、明日の準備</h3><p>閉店時に家賃・人件費とローンを支払います。収支・借入残高・在庫を確認し、予算内で発注すると翌朝に納品されます。</p></section></div><div><span class="step-number">5</span><section><h3>店舗を育てる</h3><p>「経営」の「バイト」でホールやキッチンを雇えます。採用費と営業日ごとの日給が必要です。「店舗」では拡張、「返済」では追加返済ができます。</p></section></div></div><div class="control-guide"><h3>操作方法</h3><p>スマホ：左スティックで移動 / 画面をスワイプして見回す / 操作ボタンをタップ</p><p>PC：W A S D または矢印で移動 / ドラッグで視点変更 / Eで操作 / Escで一時停止</p><p class="caption">注文カードをタップすると、その席の方を向きます。管理画面を開いている間と、アプリを離れている間は時間が止まります。</p></div><button class="secondary full-width" data-action="map">店内マップを見る</button>`, 'help');
}

function showMap() {
  openSheet('店内マップ', `<p class="muted">左がキッチン、右が客席です。設備名をタップすると、そちらに視線を向けます。</p><div class="cafe-map"><div class="map-counter"><button data-action="focus" data-id="kitchen">調理台</button><button data-action="focus" data-id="coffee">ドリンク台</button><button data-action="focus" data-id="register">レジ</button><button data-action="focus" data-id="sink">シンク</button></div><div class="map-tables">${[1,2,3,4].map(i=>SHOP_SIZES[sim.state.shop.sizeId].tableIds.includes(i)?`<button data-action="focus" data-id="table-${i}"><span>TABLE</span><strong>${i}</strong></button>`:'<span class="map-closed-area">拡張用<br>スペース</span>').join('')}</div><button class="map-storage" data-action="focus" data-id="storage">食材ストック</button><button class="map-entry" data-action="focus" data-id="door">入口</button></div><p class="caption">タップで移動はしません。左スティックで店内を歩きましょう。</p>`, 'map');
}

function showPause() {
  openSheet('ひとやすみ', `<div class="pause-title"><span class="eyebrow">TAKE A COFFEE BREAK</span><h3>お店の時間は止まっています。</h3><p class="muted">${sim.state.day}日目 · ${money(sim.state.cash)}</p></div><div class="settings-list"><label class="setting-row"><span>画質</span><select id="qualitySelect"><option value="standard" ${settings.quality==='standard'?'selected':''}>標準</option><option value="low" ${settings.quality==='low'?'selected':''}>軽量</option></select></label><label class="setting-row"><span>視点の感度</span><input id="sensitivityInput" type="range" min="0.5" max="1.8" step="0.1" value="${settings.sensitivity}"></label></div><div class="sheet-actions"><button class="primary" data-action="close">お店に戻る</button><button class="secondary" data-action="help">遊び方</button><button class="secondary" data-action="export-save">セーブを書き出す</button><label class="secondary file-label">セーブを読み込む<input id="importSave" type="file" accept=".json,application/json" hidden></label><button class="text-button" data-action="reset-confirm">新しくはじめる</button></div><p class="caption">進行状況はこのブラウザに自動保存されます。別の端末へ移すときはセーブファイルをお使いください。</p>`, 'pause');
  save();
}

function exportSave() {
  const blob = new Blob([sim.serialize()],{type:'application/json'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href=url; link.download=`komorebi-day${sim.state.day}.json`; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast('セーブファイルを書き出しました。');
}

document.addEventListener('click', (event) => {
  const button=event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const {action,id,tab}=button.dataset;
  if (action==='close') closeSheet();
  else if(action==='opening-size')showOpening(id);
  else if(action==='opening-review')showOpening(openingSize,true);
  else if(action==='opening-plans')showOpening(openingSize);
  else if(action==='opening-confirm'&&sheetKind==='opening-review')beginGame(false,openingSize);
  else if(action==='repay-loan'){if(act(sim.repayLoan(Number($('repaymentAmount').value)),'cash'))showLoan();}
  else if(action==='hire-confirm')showStaffConfirm(id);
  else if(action==='dismiss-confirm')showStaffConfirm(id,true);
  else if(action==='hire-staff'){if(act(sim.hireStaff(id),'cash'))showStaff();}
  else if(action==='dismiss-staff'){if(act(sim.dismissStaff(id)))showStaff();}
  else if(action==='expand-confirm')showExpandConfirm(id);
  else if(action==='expand-shop'){if(act(sim.expandShop(id),'cash')){world.update(0,sim.state);showShop();}}
  else if(action==='focus') {closeSheet();navigationId=id;world.focus(id);toast(id.startsWith('table-')?`テーブル${id.slice(6)}の方を向きました。左スティックで近づきましょう。`:'設備の方を向きました。左スティックで近づきましょう。');}
  else if(action==='cook') { if (act(sim.startCooking(id))) closeSheet(); }
  else if(action==='checkout') { if (act(sim.checkout(id),'cash')) showRegister(); }
  else if(action==='decline') { if(act(sim.declineOrder(id)))closeSheet(); }
  else if(action==='discard') {act(sim.discardHand());closeSheet();}
  else if(action==='management')showManagement(tab);
  else if(action==='inventory')showInventory();
  else if(action==='purchase')showPurchase();
  else if(action==='cart-minus'||action==='cart-plus') {cart[id]=Math.max(0,Math.min(99,(cart[id]||0)+(action==='cart-plus'?1:-1)));const scroll=$('sheetContent').scrollTop;showPurchase();$('sheetContent').scrollTop=scroll;}
  else if(action==='budget') {if(act(sim.setBudget(Number($('purchaseBudget').value))))showPurchase();}
  else if(action==='place-order') {if(act(sim.placeOrder(cart),'cash')){cart={};showPurchase();}}
  else if(action==='next-day') {if(act(sim.nextDay(),'arrive')){cart={};closeSheet();toast(`おはようございます。${sim.state.day}日目。仕入れを確認したら開店しましょう。`);}}
  else if(action==='open-day') {if(act(sim.openDay(),'arrive'))closeSheet();}
  else if(action==='close-confirm')showCloseConfirm();
  else if(action==='close-day') {if(act(sim.closeDay(),'ready'))showManagement('summary');}
  else if(action==='last-order') {if(act(sim.requestClosing()))closeSheet();}
  else if(action==='help')showHelp();
  else if(action==='orders')showOrders();
  else if(action==='map')showMap();
  else if(action==='export-save')exportSave();
  else if(action==='reset-confirm')openSheet('新しいお店をはじめる','<p>新しい店舗と開業ローンを選びます。最後に契約を確定すると、現在の進行状況が置き換わります。残しておきたい場合は、先にセーブを書き出してください。</p><div class="sheet-actions"><button class="secondary" data-action="close">戻る</button><button class="primary" data-action="reset">店舗選びへ</button></div>','reset');
  else if(action==='reset')showOpening('small');
});

document.addEventListener('change', async(event)=>{
  if(event.target.id==='qualitySelect'){settings.quality=event.target.value;world.setQuality(settings.quality);save();}
  if(event.target.id==='sensitivityInput'){settings.sensitivity=Number(event.target.value);save();}
  if(event.target.id==='importSave'&&event.target.files[0]){
    try {
      const file=event.target.files[0];if(file.size>1000000)throw new Error('too big');
      const candidate=new CafeSimulation(await file.text());
      sim=candidate;started=true;cart={};navigationId=null;readyStations=new Set();previousCustomers=new Set(sim.state.customers.map(c=>c.id));previousPhase=sim.state.phase;Object.assign(world.player,WORLD_LAYOUT.start);$('introOverlay').hidden=true;closeSheet();world.update(0,sim.state);save();renderHUD();toast('セーブデータを読み込みました。');
    }catch{toast('このセーブファイルは読み込めません。現在のお店は変更していません。',false);}
  }
});

$('startButton').addEventListener('click',()=>{
  showOpening('small');
});
$('continueButton').hidden=!savedGame;
if(savedGame)$('startButton').textContent='新しくはじめる';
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
joystick.addEventListener('pointerdown',(e)=>{if(!started||sheetKind)return;e.preventDefault();joystickPointer=e.pointerId;joystick.setPointerCapture(e.pointerId);stickMove(e);});
joystick.addEventListener('pointermove',(e)=>{if(e.pointerId===joystickPointer){e.preventDefault();stickMove(e);}});
for(const name of ['pointerup','pointercancel','lostpointercapture'])joystick.addEventListener(name,(e)=>{if(e.pointerId===joystickPointer){joystickPointer=null;stick={x:0,y:0};$('joystickKnob').style.transform='translate(-50%, -50%)';}});
$('world').addEventListener('pointerdown',(e)=>{if(!started||sheetKind||lookPointer!==null)return;e.preventDefault();lookPointer=e.pointerId;lookLast={x:e.clientX,y:e.clientY};$('world').setPointerCapture(e.pointerId);});
$('world').addEventListener('pointermove',(e)=>{if(e.pointerId!==lookPointer)return;world.look((e.clientX-lookLast.x)*settings.sensitivity,(e.clientY-lookLast.y)*settings.sensitivity);lookLast={x:e.clientX,y:e.clientY};});
for(const name of ['pointerup','pointercancel','lostpointercapture'])$('world').addEventListener(name,(e)=>{if(e.pointerId===lookPointer)lookPointer=null;});
window.addEventListener('keydown',(e)=>{
  if(['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))return;
  if(e.key==='Escape'){e.preventDefault();sheetKind?closeSheet():started&&showPause();return;}
  if(!started||sheetKind)return;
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
  if(started&&!sheetKind){
    const forward=-stick.y+(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0);
    const strafe=stick.x+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0);
    world.move(forward,strafe,dt);
    const step = sim.tick(dt);
    for(const event of step.events || []) {
      if(event.type==='customerLost')toast(event.message || 'お待たせしてしまい、お客さまが帰られました。', false);
      if(event.type==='staffAction'){if(event.message)toast(event.message);save();}
    }
    const ids=new Set(sim.state.customers.map(c=>c.id));
    for(const id of ids)if(!previousCustomers.has(id)){sound('arrive');const c=sim.state.customers.find(c=>c.id===id);toast(`${c.name}さんがご来店。テーブル${c.table}へ。`);}
    previousCustomers=ids;
    const ready=new Set(Object.entries(sim.state.jobs).filter(([,j])=>j?.ready).map(([key])=>key));
    for(const station of ready)if(!readyStations.has(station)){sound('ready');toast(`${MENU_BY_ID[sim.state.jobs[station].menuId]?.name}ができました。受け取りましょう。`);}
    readyStations=ready;
    if(sim.state.phase==='closing'&&previousPhase!=='closing')toast(`${sim.state.minute>=1080?'18時です。':''}新しいお客さまの入店を止めました。残りのお会計を済ませましょう。`);
    previousPhase=sim.state.phase;
    if(sim.state.phase==='closing'&&!sim.state.customers.some(c=>c.status!=='leaving')){sim.closeDay();save();showManagement('summary');}
    saveAccumulator+=dt;if(saveAccumulator>8){saveAccumulator=0;save();}
  }
  const visualState=started?sim.state:{...sim.state,customers:[{id:'demo-a',table:1,status:'eating',menuId:'latte',name:'ナオ'},{id:'demo-b',table:3,status:'eating',menuId:'coffee',name:'ハル'}]};
  world.update(sheetKind?0:dt,visualState);
  hudAccumulator+=dt;if(hudAccumulator>0.14){hudAccumulator=0;renderHUD();}
  requestAnimationFrame(frame);
}

try {
  world=createCafeWorld({canvas:$('world'),onError:(message)=>toast(message,false)});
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
