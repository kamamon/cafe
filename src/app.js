import { CafeSimulation, INGREDIENTS, MENU } from './simulation.js';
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
  settings = { ...settings, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
} catch { savedGame = null; }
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

function beginGame(resume = false) {
  if (resume && savedGame) {
    try { sim = new CafeSimulation(savedGame); } catch { sim = new CafeSimulation(); toast('保存データを読めないため、新しいお店を開始しました。', false); }
  } else { sim = new CafeSimulation(); cart = {}; Object.assign(world.player,WORLD_LAYOUT.start); }
  started = true;
  $('introOverlay').hidden = true;
  closeSheet();
  world.setQuality(settings.quality);
  previousCustomers = new Set(sim.state.customers.map((c) => c.id));
  previousPhase = sim.state.phase;
  if (!resume) {
    act(sim.openDay(), 'arrive');
    toast('開店です。左のスティックで移動、画面をスワイプして見回しましょう。');
  } else {
    toast(`${sim.state.day}日目のお店に戻りました。`);
    if (sim.state.phase === 'closed') showManagement('summary');
  }
  save(); renderHUD();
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
    return `<button class="menu-card ${requested.length?'is-requested':''}" data-action="cook" data-id="${m.id}" ${count===0 || !['open','closing'].includes(sim.state.phase) ? 'disabled':''}>${menuMark(m.id)}<div class="menu-card-content">${requested.length?`<span class="status-badge">T${requested.map(c=>c.table).join('・T')} ご注文</span>`:''}<strong>${esc(m.name)}</strong><span class="muted">${esc(m.description||'')}</span><div class="menu-card-meta"><span>${money(m.price)}</span><span>${m.duration}秒 · ${count > 0 ? `あと${count}食` : '品切れ'}</span></div></div></button>`;
  }).join('');
  openSheet(station==='coffee'?'ドリンクを作る':'お料理を作る', `<p class="muted">メニューを選ぶと材料を使って調理を始めます。完成したら、ここで受け取ってください。</p><div class="menu-grid">${html}</div><p class="caption">調理中も別の設備を使えます。トレーには1品ずつのせられます。</p>`, `cooking-${station}`);
}

function showRegister() {
  const customers = sim.state.customers.filter((c)=>c.status==='paying');
  openSheet('お会計', `<div class="register-total"><span class="eyebrow">TODAY’S SALES</span><strong>${money(sim.state.totals.revenue + sim.state.totals.tips)}</strong><span class="muted">本日の会計済み売上・チップ</span></div>${customers.length?customers.map(c=>`<div class="checkout-row"><div><span class="status-badge">TABLE ${c.table}</span><h3>${esc(c.name)}さん</h3><p class="muted">${esc(MENU_BY_ID[c.menuId]?.name)}</p></div><button class="primary" data-action="checkout" data-id="${c.id}">${money(MENU_BY_ID[c.menuId]?.price)} を会計</button></div>`).join(''):'<div class="empty-state"><p>お会計待ちのお客さまはいません。</p><span class="caption">お食事が終わると、こちらで会計できます。</span></div>'}`, 'register');
}

function managementTabs(active) {
  return `<div class="sheet-tabs"><button class="sheet-tab ${active==='today'||active==='summary'?'active':''}" data-action="management" data-tab="${sim.state.phase==='closed'?'summary':'today'}">収支</button><button class="sheet-tab ${active==='stock'?'active':''}" data-action="inventory">在庫</button><button class="sheet-tab ${active==='purchase'?'active':''}" data-action="purchase">発注</button><button class="sheet-tab ${active==='history'?'active':''}" data-action="management" data-tab="history">履歴</button></div>`;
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

function showManagement(tab = 'today') {
  const s = sim.state;
  const a = sim.getSummary();
  const recovery = sim.getRecoveryStatus();
  if (tab === 'history') {
    const history = s.history || [];
    openSheet('お店の営業記録', `${managementTabs('history')}${history.length?`<div class="history-list">${[...history].reverse().map(h=>`<div class="history-row"><div><strong>${h.day}日目</strong><span class="caption">${h.paid??h.served}組のお会計</span></div><div><strong>${money(h.sales ?? h.revenue + h.tips)}</strong><span class="caption">営業利益 ${money(h.operatingProfit)}</span></div></div>`).join('')}</div>`:'<div class="empty-state"><p>最初の1日を、ここから。</p><span class="caption">閉店すると営業記録が残ります。</span></div>'}`, 'history'); return;
  }
  const closed=s.phase==='closed';
  const note = closed ? '今日も一日、おつかれさまでした。' : s.phase==='prep' ? '食材と予算を整えて、新しい一日を。' : '一杯ずつの積み重ねが、お店の明日になります。';
  const actions = recovery.stranded ? '<p class="notice">食材と仕入れ資金が足りず、営業を続けられません。営業記録を確認し、新しいお店でもう一度挑戦できます。</p><button class="secondary" data-action="export-save">営業記録を保存</button><button class="primary" data-action="reset-confirm">新しいお店に挑戦</button>' : closed ? `<button class="primary" data-action="purchase">明日の食材を発注</button><button class="secondary" data-action="next-day">翌日へ進む</button>` : s.phase==='prep' ? '<button class="primary" data-action="open-day">お店を開ける</button>' : '<button class="secondary" data-action="close-confirm">本日の営業を終了する</button>';
  openSheet(closed?'本日の営業レポート':'お店の経営', `${managementTabs(closed?'summary':'today')}<div class="report-heading"><span class="eyebrow">DAY ${s.day} · ${closed?'CLOSE OF BUSINESS':'CAFE NOTE'}</span><h3>${note}</h3></div><div class="summary-grid">${stat('本日の売上',money(a.sales),'highlight')}${stat('残金',money(a.cash))}${stat('材料原価',money(a.ingredientCost))}${stat('固定費',money(a.expenses))}${stat('営業利益',money(a.operatingProfit),a.operatingProfit>=0?'positive':'negative')}${stat('お会計',`${a.paid} 組`)}</div><div class="ledger"><div><span>うちチップ</span><strong>${money(a.tips)}</strong></div><div><span>本日の仕入支出</span><strong>${money(a.procurement)}</strong></div><div><span>お待たせによる退店</span><strong>${a.lost} 組</strong></div><div><span>廃棄した商品</span><strong>${a.waste} 品</strong></div>${a.debt>0?`<div class="negative"><span>未払い固定費</span><strong>${money(a.debt)}</strong></div>`:''}</div><p class="caption">営業利益 ＝ 売上・チップ − 使用した材料の原価 − 固定費。仕入れは発注時の残金から支払い、材料原価との二重計上はしません。${closed?'':'固定費は閉店時に確定します。'}</p><div class="sheet-actions">${actions}</div>`, closed?'summary':'management');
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
  openSheet('明日の仕入れ', `${managementTabs('purchase')}<div class="budget-panel"><label class="field" for="purchaseBudget">本日の発注予算 <span class="caption">残金 ${money(s.cash)}</span></label><div class="budget-input-row"><span>¥</span><input id="purchaseBudget" type="number" inputmode="numeric" min="0" max="9999999" step="100" value="${s.purchaseBudget}" ${!canOrder?'disabled':''}><button class="secondary" data-action="budget" ${!canOrder?'disabled':''}>設定</button></div><p class="caption">予算の使用済み ${money(s.purchaseSpent)} · 残り ${money(Math.max(0,s.purchaseBudget-s.purchaseSpent))}</p></div>${!canOrder?'<p class="notice">発注できるのは開店前と閉店後です。営業中は在庫をご確認ください。</p>':''}<div class="purchase-list">${rows}</div><div class="purchase-total"><span>発注合計</span><strong>${money(total)}</strong></div>${purchaseWarning?`<p class="notice">${esc(purchaseWarning)}</p>`:''}<p class="caption">発注時に支払い、翌日に進むと食材が届きます。一度確定した発注は取り消せません。</p><div class="sheet-actions"><button class="primary" data-action="place-order" ${!canOrder||!quote.ok||!affordable||total<=0?'disabled':''}>${money(total)} で発注する</button>${s.phase==='closed'?'<button class="secondary" data-action="next-day">翌日へ進む</button>':''}</div>`, 'purchase');
}

function showCloseConfirm() {
  const outstanding=sim.state.customers.filter(c=>!['leaving'].includes(c.status)).length;
  openSheet('本日の営業を終了', `<div class="report-heading"><span class="eyebrow">CLOSE THE CAFE</span><h3>暖簾をしまいますか？</h3></div><p>閉店すると固定費を支払い、今日の収支をまとめます。</p>${outstanding?`<p class="notice">現在${outstanding}組のお客さまがいます。未会計の商品は売上にならず、提供前の注文はキャンセルされます。</p>`:'<p class="muted">すべてのお客さまをお見送りできています。</p>'}<div class="sheet-actions"><button class="primary" data-action="close-day">閉店して収支を確認</button><button class="secondary" data-action="close">接客に戻る</button>${sim.state.phase==='open'?'<button class="text-button" data-action="last-order">新規入店だけ止める</button>':''}</div>`, 'close-confirm');
}

function showHelp() {
  openSheet('お店のしごと', `<div class="help-steps"><div><span class="step-number">1</span><section><h3>注文を伺う</h3><p>テーブルに近づき、中央の点をお客さまへ。「注文を受ける」でオーダーが入ります。</p></section></div><div><span class="step-number">2</span><section><h3>作って、お届け</h3><p>左側のドリンク台・調理台でメニューを選び、完成後に受け取り。トレーにのせて席へ配膳します。</p></section></div><div><span class="step-number">3</span><section><h3>会計と片づけ</h3><p>お食事が終わったらレジで会計。お帰りの後はテーブルの食器を片づけます。</p></section></div><div><span class="step-number">4</span><section><h3>明日の準備</h3><p>閉店後に収支と在庫を確認。予算内で発注すると翌朝に納品されます。</p></section></div></div><div class="control-guide"><h3>操作方法</h3><p>スマホ：左スティックで移動 / 画面をスワイプして見回す / 操作ボタンをタップ</p><p>PC：W A S D または矢印で移動 / ドラッグで視点変更 / Eで操作 / Escで一時停止</p><p class="caption">注文カードをタップすると、その席の方を向きます。管理画面を開いている間と、アプリを離れている間は時間が止まります。</p></div><button class="secondary full-width" data-action="map">店内マップを見る</button>`, 'help');
}

function showMap() {
  openSheet('店内マップ', `<p class="muted">左がキッチン、右が客席です。設備名をタップすると、そちらに視線を向けます。</p><div class="cafe-map"><div class="map-counter"><button data-action="focus" data-id="kitchen">調理台</button><button data-action="focus" data-id="coffee">ドリンク台</button><button data-action="focus" data-id="register">レジ</button><button data-action="focus" data-id="sink">シンク</button></div><div class="map-tables">${[1,2,3,4].map(i=>`<button data-action="focus" data-id="table-${i}"><span>TABLE</span><strong>${i}</strong></button>`).join('')}</div><button class="map-storage" data-action="focus" data-id="storage">食材ストック</button><button class="map-entry" data-action="focus" data-id="door">入口</button></div><p class="caption">タップで移動はしません。左スティックで店内を歩きましょう。</p>`, 'map');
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
  else if(action==='reset-confirm')openSheet('新しいお店をはじめる','<p>現在の進行状況をリセットします。残しておきたい場合は、先にセーブを書き出してください。</p><div class="sheet-actions"><button class="secondary" data-action="close">戻る</button><button class="danger" data-action="reset">リセットしてはじめる</button></div>','reset');
  else if(action==='reset')beginGame(false);
});

document.addEventListener('change', async(event)=>{
  if(event.target.id==='qualitySelect'){settings.quality=event.target.value;world.setQuality(settings.quality);save();}
  if(event.target.id==='sensitivityInput'){settings.sensitivity=Number(event.target.value);save();}
  if(event.target.id==='importSave'&&event.target.files[0]){
    try {
      const file=event.target.files[0];if(file.size>1000000)throw new Error('too big');
      const candidate=new CafeSimulation(await file.text());
      sim=candidate;started=true;$('introOverlay').hidden=true;closeSheet();save();renderHUD();toast('セーブデータを読み込みました。');
    }catch{toast('このセーブファイルは読み込めません。現在のお店は変更していません。',false);}
  }
});

$('startButton').addEventListener('click',()=>{
  if(savedGame)openSheet('新しいお店をはじめる','<p>保存済みのお店を上書きして、新しくはじめますか？</p><div class="sheet-actions"><button class="secondary" data-action="close">戻る</button><button class="primary" data-action="reset">新しくはじめる</button></div>','reset');
  else beginGame(false);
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
    for(const event of step.events || []) if(event.type==='customerLost') toast(event.message || 'お待たせしてしまい、お客さまが帰られました。', false);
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
  const visualState=started?sim.state:{...sim.state,customers:[{id:'demo-a',table:2,status:'eating',menuId:'latte',name:'ナオ'},{id:'demo-b',table:3,status:'eating',menuId:'coffee',name:'ハル'}]};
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
