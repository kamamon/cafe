import { LOCATIONS, SHOP_SIZES, PROPERTY_TYPES, EQUIPMENT_CATALOG, STAFF_ROLES, INGREDIENTS, MENU, SOURCES, MODEL_NOTES, DEFAULT_OPENING_PLAN, quoteOpening } from './economy-data.js';

const money = (n) => `${Number(n)<0?'−':''}¥${Math.abs(Math.round(Number(n)||0)).toLocaleString('ja-JP')}`;
const num = (n, digits = 0) => (Number(n) || 0).toLocaleString('ja-JP', { maximumFractionDigits:digits });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone = (value) => JSON.parse(JSON.stringify(value));
const equipmentNames = { coffee:'コーヒー設備', kitchen:'調理設備', refrigeration:'冷蔵・冷凍・製氷', washing:'洗浄設備' };
const skillNames = { coffee:'コーヒー', kitchen:'調理', service:'接客' };
const line = (label, value, note = '', className = '') => `<div class="${className}"><span>${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span><strong>${value}</strong></div>`;
const stat = (label, value, className = '') => `<div class="summary-stat ${className}"><span>${esc(label)}</span><strong>${value}</strong></div>`;
const meter = (value, label) => `<div class="quality-meter" role="meter" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Number(value)||0)}"><span style="width:${Math.max(0,Math.min(100,Number(value)||0))}%"></span></div>`;

export function createManagementUI(ctx) {
  let openingPlan = clone(DEFAULT_OPENING_PLAN);
  let openingStep = 0;
  let cart = {};
  let orderMode = 'regular';
  let currentTab = 'today';
  let selectedMonth = null;
  const sim = () => ctx.getSim();
  const state = () => sim().state;
  const $ = (id) => document.getElementById(id);
  const editable = () => ['prep','closed'].includes(state().phase);
  const finance = () => sim().getFinanceOverview();
  const menuDetails = (id) => sim().getMenuDetails(id);
  const show = (title, html, kind = 'management') => ctx.openSheet(title, html, kind);
  const keepScroll = (fn) => { const scroll = $('sheetContent').scrollTop; fn(); $('sheetContent').scrollTop = scroll; };
  const tabs = (active) => `<nav class="sheet-tabs" aria-label="経営メニュー。横にスクロールできます">${[['today','今日'],['month','月次収支'],['menu','商品・価格'],['practice','練習'],['marketing','集客'],['purchase','発注'],['stock','在庫'],['loan','ローン'],['staff','バイト'],['shop','店舗・設備'],['sources','調査資料']].map(([id,label])=>`<button class="sheet-tab ${id===active?'active':''}" data-action="management" data-tab="${id}" ${id===active?'aria-current="page"':''}>${label}</button>`).join('')}</nav>`;
  const panel = (tab, title, body) => { currentTab=tab; show(title,`${tabs(tab)}${body}`); };
  const phaseNotice = () => editable() ? '' : '<p class="notice">営業中は条件を変更できません。閉店後に設定できます。</p>';
  const afterHours = () => Number(state().afterHoursMinutes ?? 120);
  const dateLabel = () => state().calendar?.date || state().date || `${state().day}日目`;

  function showOpening(step = 0, reset = false) {
    if (reset) openingPlan = clone(DEFAULT_OPENING_PLAN);
    openingStep = Math.max(0,Math.min(3,Number(step)||0));
    const q = quoteOpening(openingPlan);
    const headings = ['立地を選ぶ','お店の広さと物件','設備をひとつずつ選ぶ','資金計画を確かめる'];
    let body = `<div class="opening-intro"><span class="eyebrow">YOUR FIRST CAFE · ${openingStep+1} / 4</span><h3>${headings[openingStep]}</h3><p>立地と設備が、初期投資・毎月の支払い・お店の可能性を変えます。</p></div><div class="opening-steps" aria-label="開業プランの手順">${['立地','物件','設備','資金'].map((label,i)=>`<button data-action="opening-step" data-step="${i}" class="${i===openingStep?'active':''}">${i+1}<span>${label}</span></button>`).join('')}</div>`;
    if (openingStep === 0) {
      body += `<div class="opening-plans">${Object.entries(LOCATIONS).map(([id,p])=>`<button class="opening-plan ${openingPlan.locationId===id?'is-selected':''}" data-action="opening-location" data-id="${id}" aria-pressed="${openingPlan.locationId===id}"><span class="plan-top"><strong>${esc(p.name)}</strong><span class="plan-capacity">${money(p.rentPerTsubo)}/坪</span></span><span class="plan-description">${esc(p.description)}</span><span class="plan-bottom"><span>月額家賃 ${money(p.rentPerTsubo*SHOP_SIZES[openingPlan.sizeId].tsubo)}</span><span>保証金 ${p.depositMonths}か月分</span></span></button>`).join('')}</div><p class="caption">千葉・東京の募集賃料などを参考にした比較用の立地です。実在する空き物件の販売ではありません。商圏の強さと価格への納得感は別々に変わります。</p>`;
    } else if (openingStep === 1) {
      body += `<h4 class="section-title">広さと客席</h4><div class="opening-plans">${Object.entries(SHOP_SIZES).map(([id,p])=>`<button class="opening-plan ${openingPlan.sizeId===id?'is-selected':''}" data-action="opening-size" data-id="${id}" aria-pressed="${openingPlan.sizeId===id}"><span class="plan-top"><strong>${esc(p.name)}</strong><span class="plan-capacity">${p.tsubo}坪・${p.seats}席</span></span><span class="plan-description">${p.tableIds.length}卓 / バイト最大${p.maxStaff}人 / 月額家賃 ${money(p.tsubo*LOCATIONS[openingPlan.locationId].rentPerTsubo)}</span></button>`).join('')}</div><h4 class="section-title">物件の状態</h4><div class="opening-plans">${Object.entries(PROPERTY_TYPES).map(([id,p])=>`<button class="opening-plan ${openingPlan.propertyType===id?'is-selected':''}" data-action="opening-property" data-id="${id}" aria-pressed="${openingPlan.propertyType===id}"><span class="plan-top"><strong>${esc(p.name)}</strong></span><span class="plan-description">${esc(p.description)}</span><span class="plan-bottom">工事計画 ${money(p.fitoutPerTsubo)}/坪</span></button>`).join('')}</div><p class="caption">内装・給排水・電気工事と、持ち込む厨房機器を分けて見積もります。工事費は物件条件によって大きく変わるためモデル上の予算です。</p>`;
    } else if (openingStep === 2) {
      body += `<p class="muted">新品・中古の公表価格を積み上げました。上位設備は速度・安定性・保管量を改善します。味づくりには練習も必要です。</p>${Object.entries(EQUIPMENT_CATALOG).map(([category,tiers])=>`<section class="equipment-group"><h4 class="section-title">${equipmentNames[category]}</h4><div class="tier-choices">${Object.entries(tiers).map(([id,item])=>`<button class="tier-choice ${openingPlan.equipment[category]===id?'selected':''}" data-action="opening-equipment" data-category="${category}" data-id="${id}" aria-pressed="${openingPlan.equipment[category]===id}"><span>${esc(item.name)}</span><strong>${money(item.price)}</strong></button>`).join('')}</div>${equipmentDetail(tiers[openingPlan.equipment[category]])}</section>`).join('')}`;
    } else {
      const size = SHOP_SIZES[openingPlan.sizeId];
      body += `<div class="plan-review-heading"><span class="status-badge">${esc(LOCATIONS[openingPlan.locationId].name)}</span><h4>${size.tsubo}坪・${size.seats}席 / ${esc(PROPERTY_TYPES[openingPlan.propertyType].name)}</h4></div><div class="funding-fields"><label class="field">自己資金（円）<input id="openingCapital" type="number" inputmode="numeric" min="0" max="100000000" step="100000" value="${openingPlan.ownCapital}" data-opening="ownCapital"></label><label class="field">運転資金・生活費の備え<select data-opening="workingCapitalMonths"><option value="3" ${openingPlan.workingCapitalMonths===3?'selected':''}>3か月分</option><option value="6" ${openingPlan.workingCapitalMonths===6?'selected':''}>6か月分</option></select></label><label class="field">返済期間<select data-opening="loanYears">${[5,7,10].map(n=>`<option value="${n}" ${openingPlan.loanYears===n?'selected':''}>${n}年 / ${n*12}回</option>`).join('')}</select></label></div><div class="ledger opening-ledger">${q.items.map(i=>line(i.label,money(i.amount),i.note)).join('')}${line('必要資金の合計',money(q.totalCost),'運転資金を含む','ledger-total')}</div><div class="finance-hero"><span>必要資金 − 自己資金 ＝ 開業ローン</span><strong>${money(q.loanPrincipal)}</strong><p>年利 ${(q.annualRate*100).toFixed(1)}% / ${q.loanMonths}回 / 元利均等返済</p><div class="loan-monthly">毎月 <b>${money(q.monthlyPayment)}</b></div></div><div class="ledger">${line('開業直後の手元資金',money(q.workingCash))}${line('月額家賃',money(q.monthlyRent))}${line('想定月額固定費',money(q.estimatedMonthlyFixed),'人件費・返済・店主生活費は別')}${line('開業時の来店予測',`${num(q.estimatedDailyCustomers)}人/日`,q.estimatedDemandNote)}${line('資金収支が均衡する客数',`${num(q.breakEvenCustomers)}人/営業日`,q.breakEvenNote)}</div>${q.estimatedDailyCustomers<q.breakEvenCustomers?`<p class="notice">開業時の来店予測 ${q.estimatedDailyCustomers}人は、資金収支が均衡する目安 ${q.breakEvenCustomers}人を下回っています。立ち上がりの赤字に備え、家賃・席数・生活費・価格を検討してください。</p>`:''}<p class="caption">借入条件はゲーム内の比較用設定です。大きなお店や高額な設備を選んでも、十分な注文が入るとは限りません。</p>${ctx.hasSave()?'<p class="notice">開業を確定すると、現在の新モデルのセーブを置き換えます。確定前は変更されません。</p>':''}`;
    }
    if(openingStep<3)body+=`<div class="opening-running-total"><span>このプランの必要資金</span><strong>${money(q.totalCost)}</strong><small>うち借入 ${money(q.loanPrincipal)}</small></div>`;
    body+=`<div class="sheet-actions">${openingStep===3?'<button class="primary" data-action="opening-confirm">この資金計画で開業する</button>':`<button class="primary" data-action="opening-step" data-step="${openingStep+1}">次へ · ${headings[openingStep+1]}</button>`}${openingStep>0?`<button class="secondary" data-action="opening-step" data-step="${openingStep-1}">ひとつ戻る</button>`:'<button class="secondary" data-action="close">戻る</button>'}</div>`;
    show('開業プラン', body, openingStep===3?'opening-review':'opening');
  }

  function equipmentDetail(item) {
    return `<details class="equipment-detail"><summary>購入品と価格の内訳を見る</summary><div class="ledger">${(item.items||[]).map(i=>line(i.name,money(i.price),i.note)).join('')}</div><p class="caption">${esc(item.assumption || '価格は調査日の掲載額。搬入・接続工事は別に見積もっています。')}</p></details>`;
  }

  function demandCard() {
    const d = sim().getDemandForecast();
    const min = d.min ?? d.minCustomers ?? d.range?.min ?? 0;
    const max = d.max ?? d.maxCustomers ?? d.range?.max ?? 0;
    const weather=typeof d.weather==='object'?d.weather.name:({clear:'晴れ',sunny:'晴れ',cloudy:'曇り',rain:'雨',rainy:'雨'}[d.weather]||d.weather);
    const drivers = [`天気：${weather}`,`価格受容 ${num(d.priceAcceptance*100)}%`,`平均品質 ${num(d.averageQuality,1)}`,`平均単価 ${money(d.averagePrice)}`];
    return `<div class="demand-card"><span class="eyebrow">${state().phase==='closed'?'NEXT BUSINESS DECISION':'TODAY’S OUTLOOK'}</span><div><h4>${state().phase==='closed'?'現在の条件の見込み':'来店の見込み'}</h4><strong>${num(min)}–${num(max)}<small>人</small></strong></div><p>${esc(d.note || '曜日・天気・認知・評判・価格をもとにした見込みです。')}</p><div class="driver-tags">${drivers.map(x=>`<span>${esc(typeof x==='object'?x.label||x.name||`${x.factor}: ${x.value}`:x)}</span>`).join('')}</div><small>${SHOP_SIZES[state().shop.sizeId].seats}席 / 会計できた分だけが売上になります。</small></div>`;
  }

  function showToday() {
    const s=state(), t=s.totals, f=finance(), closed=s.phase==='closed';
    const summary=sim().getSummary();
    panel('today',closed?'閉店後の経営ノート':'今日の営業',`<div class="report-heading"><span class="eyebrow">${esc(dateLabel())} · DAY ${s.day}</span><h3>${closed?'今日の結果を、明日に。':s.phase==='prep'?'一日の準備をしましょう。':'お店のいまを確かめる。'}</h3></div><div class="summary-grid">${stat('売上',money(t.revenue))}${stat('営業利益（概算）',money(summary.operatingProfit??summary.profit??0))}${stat('会計済み客数',`${num(t.paid??t.served)}人`)}${stat('手元資金',money(s.cash))}</div><div class="ledger">${line('使用・廃棄原価（合計）',money(t.ingredientCost))}${line('うち廃棄した食材',money(t.wasteCost),'使用・廃棄原価の内訳')}${line('本日発生した固定費等',money(summary.dailyExpenses??summary.expenses??0))}${line('未払費用・利息',money(f.payables+(s.loan.interestDue||0)),'月末の現金支払いに備える')}${line('借入残元金',money(s.loan.balance))}</div><div class="lost-customers"><span>逃した注文 ${num(t.lost)}人</span><small>満席 ${num(t.lostFull)} / 価格 ${num(t.lostPrice)} / 品切れ ${num(t.lostStock)} / 待ち時間 ${num(t.lostWait)}</small></div>${demandCard()}${closed?`<div class="after-hours-banner"><strong>閉店後の時間 ${afterHours()}分</strong><span>練習・商品開発・SNS投稿で共有します。</span></div><div class="quick-management"><button data-action="management" data-tab="practice">練習する</button><button data-action="management" data-tab="menu">商品を育てる</button><button data-action="management" data-tab="marketing">SNSを投稿</button></div>`:''}<p class="caption">利益と現金は別に管理します。食材の前払い・借入元金の返済・店主生活費は、そのまま営業費用にはなりません。</p><div class="sheet-actions">${closed?'<button class="primary" data-action="next-day">翌日へ進む</button><button class="secondary" data-action="management" data-tab="month">月次収支を見る</button>':s.phase==='prep'?'<button class="primary" data-action="open-day">自分で接客をはじめる</button><button class="secondary" data-action="simulate-confirm">この日の接客工程を自動計算</button><button class="text-button" data-action="rest-confirm">今日は休業する</button>':'<button class="primary" data-action="close">接客に戻る</button><button class="secondary" data-action="close-confirm">営業を終了する</button>'}</div>`);
  }

  function showMonth() {
    const s=state(), f=finance(), m=sim().getMonthlyReport(selectedMonth||s.date.slice(0,7))||sim().getMonthlyReport();
    panel('month','月次の収支と資金繰り',`<div class="report-heading"><span class="eyebrow">MONTHLY BUSINESS REPORT</span><h3>${esc(m.month)} の経営</h3></div><label class="field">表示する月<select data-report-month>${m.months.map(key=>`<option value="${key}" ${key===m.month?'selected':''}>${key}</option>`).join('')}</select></label><div class="summary-grid">${stat('売上',money(m.revenue))}${stat('営業利益（概算）',money(m.operatingProfit??m.profit))}${stat('会計済み客数',`${num(m.paid??m.served)}人`)}${stat('月末時点の残元金',money(m.loanBalance))}</div><h4 class="section-title">損益 · 発生した収益と費用</h4><div class="ledger">${line('売上',money(m.revenue))}${line('使用・廃棄原価（合計）',money(m.ingredientCost))}${line('うち廃棄・練習原価',money((m.wasteCost||0)+(m.practiceCost||0)),'上の原価に含む内訳')}${line('家賃',money(m.rent))}${line('人件費',money(m.wages))}${line('光熱費・その他',money((m.utilities||0)+(m.other||0)))}${line('広告費',money(m.advertising??m.adCost))}${line('採用・開発・配送費',money((m.hiringFees||0)+(m.research||0)+(m.shipping||0)))}${line('支払利息（発生分）',money(m.interestAccrued))}${line('利息を含む利益',money(m.netProfit),'','ledger-total')}</div><h4 class="section-title">この月の現金の動き</h4><div class="ledger">${line('現金収入',money(m.cashIn))}${line('現金支出',money(m.cashOut),'仕入前払・投資・返済・生活費を含む')}${line('うち元金返済',money(m.loanPrincipalPaid))}${line('うち店主生活費',money(m.ownerDraw))}${line('生活費の引出し不足',money(m.ownerDrawShortfall))}${line('現金増減',money(m.cashChange),'','ledger-total')}</div><h4 class="section-title">現在の資金 · これから払うお金</h4><div class="ledger">${line('現金残高',money(s.cash))}${line('未払費用',money(f.payables))}${line('未払利息',money(s.loan.interestDue))}${line('返済待ち元金',money(s.loan.principalArrears),'残元金に含まれています')}${line('通常の月返済',money(f.monthlyPayment))}${line('在庫の取得原価',money(f.inventoryValue))}${line('未納仕入の前払い残',money(f.prepaidProcurement))}${line('保証金',money(f.deposit),'現金化していない資産')}</div><label class="field" for="ownerDraw">店主の生活費 / 月</label><div class="budget-input-row"><span>¥</span><input id="ownerDraw" type="number" min="0" max="1000000" step="10000" value="${f.ownerDraw}" inputmode="numeric" ${editable()?'':'disabled'}><button class="secondary" data-action="owner-draw" ${editable()?'':'disabled'}>設定</button></div><p class="caption">生活費は利益計算外の引出しです。月末に現金の範囲内で引き出します。家賃・固定費・利息は休業日も発生します。給与は出勤日に計上し、月末に支払います。初月家賃は開業時に前払い済みです。</p><details class="equipment-detail"><summary>これまでの営業</summary><div class="history-list">${(s.history||[]).slice(-31).reverse().map(h=>`<div class="history-row"><span>${esc(h.date||`${h.day}日目`)}</span><span>売上 ${money(h.revenue)}</span><strong>${money(h.operatingProfit??h.profit)}</strong></div>`).join('')||'<p class="caption">まだ営業記録はありません。</p>'}</div></details><p class="accounting-note">税込の簡易管理会計です。税務申告、消費税の精算、税法上の減価償却は再現していません。</p>`);
  }

  function showMenu() {
    const s=state();
    panel('menu','メニュー開発と価格',`<div class="report-heading"><span class="eyebrow">MAKE YOUR SIGNATURE</span><h3>おいしさに、値段をつける。</h3></div><p class="muted">価格は注文時に確定します。品質が育つと高い価格も受け入れられやすくなりますが、立地の客層や評判も影響します。</p>${phaseNotice()}<div class="product-list">${MENU.map(item=>{
      const d=menuDetails(item.id), m=s.menu[item.id];
      const quality=d.quality??0, acceptance=d.acceptance??d.priceAcceptance??0;
      return `<section class="product-card"><div class="product-title">${ctx.menuMark(item.id)}<div><span class="eyebrow">${item.station==='coffee'?'DRINK':'FOOD'}</span><h4>${esc(item.name)}</h4><span class="caption">${m.unlocked?`レシピ完成度 ${num(m.recipeLevel,1)}/100 / 販売 ${num(m.salesCount)}食`:`開発 ${num(m.development)}% / 100%で販売開始`}</span></div></div>${m.unlocked?`<div class="product-quality"><span>品質 <b>${num(quality,1)} / 100</b></span>${meter(quality,`${item.name}の品質`)}</div><div class="product-metrics"><span>材料原価 <strong>${money(d.ingredientCost??d.cost)}</strong></span><span>価格受容の目安 <strong>${num(acceptance<=1?acceptance*100:acceptance)}%</strong></span></div><label class="field" for="price-${item.id}">販売価格 / 1食（税込）</label><div class="budget-input-row"><span>¥</span><input id="price-${item.id}" type="number" inputmode="numeric" min="100" max="5000" step="10" value="${m.price}" ${editable()?'':'disabled'}><button class="secondary" data-action="menu-price" data-id="${item.id}" ${editable()?'':'disabled'}>設定</button></div><div class="product-actions"><button class="secondary" data-action="menu-toggle" data-id="${item.id}" ${editable()?'':'disabled'}>${m.enabled?'販売を休止する':'販売を再開する'}</button><button class="secondary" data-action="develop-menu" data-id="${item.id}" ${s.phase==='closed'&&afterHours()>=60?'':'disabled'}>レシピ改良 · 60分</button></div><p class="caption">${m.enabled?'提供中':'販売休止中'} / 納得価格の目安 ${money(d.fairPrice??d.willingPrice)} / 調理可能 ${sim().availableServings(item.id)}食</p>`:`<p class="muted">${esc(item.description)}</p><button class="primary full-width" data-action="develop-menu" data-id="${item.id}" ${s.phase==='closed'&&afterHours()>=60?'':'disabled'}>開発する · 60分 / ${money(item.developmentCost)}</button>`}<p class="caption">1回：60分 ＋ ${money(item.developmentCost)} ＋ 試作2食分の材料。${m.unlocked?'閉店後に改良できます。':'2回の開発で販売開始。材料は先に発注してください。'}</p></section>`;
    }).join('')}</div><p class="accounting-note">品質・価格受容率はゲーム用のモデル値です。設備の価格だけで味が決まる仕組みにはしていません。</p>`);
  }

  function showPractice() {
    const s=state();
    panel('practice','閉店後の練習',`<div class="report-heading"><span class="eyebrow">ONE CUP BETTER</span><h3>今日より、少し上手に。</h3></div><div class="after-hours-banner"><strong>残り ${afterHours()}分</strong><span>練習・開発・SNSで共用 / 翌日に120分へ回復</span></div>${s.phase!=='closed'?'<p class="notice">練習は営業を終えてから行えます。営業中の経験でも技能が少しずつ育ちます。</p>':''}<div class="skill-list">${Object.entries(skillNames).map(([id,name])=>`<section class="skill-card"><div><h4>${name}</h4><strong>${num(s.skills[id],1)}<small> / 100</small></strong></div>${meter(s.skills[id],`${name}の熟練度`)}<p>${{coffee:'抽出・ミルク・味の確認を繰り返します。',kitchen:'火加減・段取り・盛りつけを練習します。',service:'注文確認と配膳の段取りを見直します。'}[id]}</p><button class="secondary full-width" data-action="practice" data-id="${id}" ${s.phase==='closed'&&afterHours()>=30?'':'disabled'}>30分練習する${id==='service'?'':' · 材料を使用'}</button></section>`).join('')}</div><p class="caption">練習の上達幅は熟練するほど小さくなります。食材を使う練習は在庫と原価に反映されます。無限に練習して一晩で最高品質にはできません。</p>`);
  }

  function showMarketing() {
    const s=state(), m=s.marketing;
    panel('marketing','SNSと広告',`<div class="report-heading"><span class="eyebrow">LET THE NEIGHBORHOOD KNOW</span><h3>お店を知ってもらう。</h3></div><div class="summary-grid">${stat('認知度',`${num(m.awareness<=1?m.awareness*100:m.awareness,1)}%`)}${stat('フォロワー',`${num(m.followers)}人`)}${stat('今月の広告費',money(m.monthSpent))}${stat('広告からの来店',`${num(m.attributedVisits)}人`)}</div><section class="marketing-card"><span class="status-badge">SNS · ORGANIC</span><h4>今日の一杯を投稿</h4><p>お店の味や雰囲気を伝えます。反応は品質・評判・これまでの発信で変わります。</p><button class="primary full-width" data-action="post-sns" ${s.phase==='closed'&&afterHours()>=15?'':'disabled'}>SNSに投稿する · 閉店後15分</button><p class="caption">残り ${afterHours()}分 / 無料 / 繰り返すほど伸び幅は小さくなります。</p></section><section class="marketing-card"><span class="status-badge">LOCAL ADVERTISING</span><h4>商圏に向けた有料広告</h4><label class="field" for="adBudget">1営業日の広告予算</label><div class="budget-input-row"><span>¥</span><input id="adBudget" type="number" min="0" max="20000" step="100" inputmode="numeric" value="${m.dailyBudget}" ${editable()?'':'disabled'}><button class="secondary" data-action="ad-budget" ${editable()?'':'disabled'}>設定</button></div><p class="caption">0円で停止。月30万円が上限です。開店時に費用を支払い、認知と来店候補に反映します。予算を増やしても、同じ割合では伸びません。</p><div class="ledger">${line('これまでのリーチ',`${num(m.reach)}人`)}${line('問い合わせ・来店検討',`${num(m.inquiries)}件`)}</div></section>${demandCard()}<p class="accounting-note">反応率・効果の減衰は比較のための仮定です。満席・品切れ・価格不一致があると、広告を出しても売上になりません。</p>`);
  }

  function showLoan() {
    const s=state(), l=s.loan, f=finance();
    const percent=l.originalPrincipal?100*(1-l.balance/l.originalPrincipal):100;
    panel('loan','開業ローン',`<div class="finance-hero"><span>${l.balance>0?'お店の投資を、毎月返す。':'開業ローンを完済しました。'}</span><strong>${money(l.balance)}</strong><p>借入残元金 / ${num(percent,1)}%返済済み</p><div class="loan-meter"><span style="width:${Math.max(0,Math.min(100,percent))}%"></span></div></div><div class="ledger">${line('開業時の借入',money(l.originalPrincipal))}${line('年利',`${((l.annualRate??0.04)*100).toFixed(1)}%`,'元利均等・固定金利モデル')}${line('通常の月返済',money(f.monthlyPayment))}${line('返済済み元金',money(l.totalPrincipalPaid))}${line('支払済み利息',money(l.totalInterestPaid))}${line('発生済み・未払い利息',money(l.interestDue))}${line('返済待ち元金',money(l.principalArrears),'残元金の内数。借金に二重加算しません')}${line('手元資金',money(s.cash))}</div><label class="field" for="repaymentAmount">追加で返済する金額</label><div class="budget-input-row"><span>¥</span><input id="repaymentAmount" type="number" inputmode="numeric" min="1" max="${Math.floor(s.cash)}" step="10000" value="${Math.min(100000,Math.floor(s.cash),Math.ceil(l.balance+(l.interestDue||0)))}" ${editable()?'':'disabled'}><button class="secondary" data-action="repay-loan" ${editable()&&l.balance+(l.interestDue||0)>0?'':'disabled'}>返済</button></div><p class="caption">月末に返済します。休業日も利息は発生します。繰上返済は未払い利息から充当され、残りが元金を減らします。借入元金の返済は経費ではありません。</p>${phaseNotice()}`);
  }

  function showStaff() {
    const s=state(), p=SHOP_SIZES[s.shop.sizeId], loc=LOCATIONS[s.shop.locationId];
    panel('staff','バイトの採用と勤務',`<div class="report-heading"><span class="eyebrow">A SMALL TEAM</span><h3>人の力と、人件費。</h3></div><p class="muted">この店舗は合計${p.maxStaff}人まで。出勤人数と勤務時間は開店時に確定し、その日の途中では変わりません。</p>${phaseNotice()}<div class="staff-list">${Object.entries(STAFF_ROLES).map(([id,role])=>{
      const count=s.staff.hired[id]||0, hours=s.staff.hours?.[id]??4;
      const rate=loc.hourlyWage[id];
      return `<section class="staff-card"><div class="plan-top"><h4>${esc(role.name)}</h4><span class="status-badge">${count}人 / 最大2人</span></div><p>${esc(role.description|| (id==='hall'?'注文・会計・テーブルの片づけを担当します。':'調理の段取りを手伝い、調理時間を短くします。'))}</p><div class="ledger">${line('時給',money(rate))}${line('1人の採用費',money(role.hiringFee),'募集・研修の予算モデル')}${line('1人の基本日額',money(rate*hours),`${hours}時間勤務。別途付帯負担を計上`)}</div><label class="setting-row"><span>1日の勤務時間</span><select data-staff-hours="${id}" ${editable()?'':'disabled'}>${[4,6,8].map(n=>`<option value="${n}" ${hours===n?'selected':''}>${n}時間</option>`).join('')}</select></label><div class="product-actions"><button class="primary" data-action="hire-staff" data-id="${id}" ${editable()&&count<2&&Object.values(s.staff.hired).reduce((a,b)=>a+b,0)<p.maxStaff&&s.cash>=role.hiringFee?'':'disabled'}>1人採用する</button><button class="secondary" data-action="dismiss-staff" data-id="${id}" ${editable()&&count>0?'':'disabled'}>1人減らす</button></div></section>`;
    }).join('')}</div><p class="caption">地域別の最低賃金を参考に設定しています。付帯負担率は雇用条件を簡略化した予算上の仮定です。営業日ごとに人件費が発生し、月末に給与を支払います。</p>`);
  }

  function showShop() {
    const s=state(), size=SHOP_SIZES[s.shop.sizeId], loc=LOCATIONS[s.shop.locationId];
    
    panel('shop','店舗と設備への投資',`<div class="report-heading"><span class="eyebrow">YOUR PLACE IN THE CITY</span><h3>${esc(loc.name)}の${size.seats}席。</h3></div><p class="muted">${size.tsubo}坪 / ${size.tableIds.length}卓 / ${esc(PROPERTY_TYPES[s.shop.propertyType].name)}。広さを増やすと、家賃・固定費も増えます。</p>${phaseNotice()}<h4 class="section-title">客席を広げる</h4><div class="opening-plans">${Object.entries(SHOP_SIZES).map(([id,p])=>{
      const cost=sim().getExpansionQuote?.(id)?.cost ?? Math.max(0,(p.tsubo-size.tsubo)*PROPERTY_TYPES[s.shop.propertyType].fitoutPerTsubo+(p.furnitureCost||0)-(size.furnitureCost||0)+(p.tsubo-size.tsubo)*loc.rentPerTsubo*(loc.depositMonths+1));
      return `<div class="shop-size-card"><div class="plan-top"><h4>${esc(p.name)}</h4><span class="status-badge">${p.tsubo}坪 / ${p.seats}席</span></div><div class="shop-table-diagram">${[1,2,3,4,5,6].map(i=>`<span class="${p.tableIds.includes(i)?'active':''}">${p.tableIds.includes(i)?`T${i}`:''}</span>`).join('')}</div><p class="caption">家賃 ${money(p.tsubo*loc.rentPerTsubo)}/月 / 雇用上限${p.maxStaff}人</p>${id===s.shop.sizeId?'<span class="status-badge">現在のお店</span>':p.tsubo>size.tsubo?`<button class="secondary full-width" data-action="expand-confirm" data-id="${id}" ${editable()?'':'disabled'}>拡張の見積もりを確認</button>`:'<p class="caption">縮小はできません。</p>'}</div>`;
    }).join('')}</div><h4 class="section-title">設備を入れ替える</h4>${Object.entries(EQUIPMENT_CATALOG).map(([category,tiers])=>`<section class="equipment-group"><h4>${equipmentNames[category]}</h4><p class="caption">現在：${esc(tiers[s.shop.equipment[category]].name)}</p><div class="tier-choices">${Object.entries(tiers).map(([id,item])=>`<button class="tier-choice ${s.shop.equipment[category]===id?'selected':''}" data-action="upgrade-confirm" data-category="${category}" data-id="${id}" ${editable()&&['basic','standard','premium'].indexOf(id)>['basic','standard','premium'].indexOf(s.shop.equipment[category])?'':'disabled'}><span>${esc(item.name)}</span><strong>${money(item.price)}</strong></button>`).join('')}</div>${equipmentDetail(tiers[s.shop.equipment[category]])}</section>`).join('')}<p class="caption">設備購入と増床は現金で支払います。上位設備に買い替えても既存ローンは残ります。旧設備の売却益は見込んでいません。</p>`);
  }

  function showInventory() {
    const s=state(), p=sim().getProcurementOverview();
    panel('stock','在庫と鮮度',`<p class="muted">納品済みの食材だけを使えます。期限の近いロットから消費し、期限切れは廃棄損として計上します。</p><div class="inventory-list">${Object.entries(INGREDIENTS).map(([id,item])=>{
      const lots=(p.stockLots||[]).filter(l=>l.ingredientId===id&&l.quantity>0);
      const next=lots.map(l=>l.expiresDate).filter(Boolean).sort()[0];
      return `<div class="inventory-row"><div><strong>${esc(item.name)}</strong><span class="caption">${esc(item.packageLabel)} / 保管目安${item.shelfLifeDays}日</span>${next?`<span class="caption">最も近い期限 ${esc(next)}</span>`:''}</div><div class="inventory-count"><strong>${num(s.inventory[id])}<small>${esc(item.unit)}</small></strong>${s.pendingDelivery[id]?`<span class="caption">未納 ${num(s.pendingDelivery[id])}</span>`:''}</div></div>`;
    }).join('')}</div><div class="ledger">${line('在庫の取得原価',money(finance().inventoryValue))}${line('冷蔵の保管量',`${num(p.storage?.cold?.used,1)} / ${num(p.storage?.cold?.capacity,1)}`,'容量係数はゲーム用の換算')}${line('今日の廃棄損',money(s.totals.wasteCost))}</div><p class="caption">牛乳は開封後の使い切りを想定し、生鮮品を短い間隔で分納します。保管期限はゲーム用に簡略化しています。</p><div class="sheet-actions"><button class="primary" data-action="purchase">月間発注・緊急便を確認</button></div>`);
  }

  function showPurchase() {
    const s=state(), p=sim().getProcurementOverview(), q=sim().quoteOrder(cart,orderMode);
    const regular=orderMode==='regular';
    panel('purchase','月間発注と緊急調達',`<div class="report-heading"><span class="eyebrow">PLAN A MONTH AHEAD</span><h3>必要な量を、必要な日に。</h3></div><div class="purchase-mode" role="group" aria-label="発注方法"><button class="${regular?'selected':''}" data-action="order-mode" data-id="regular">月1回の通常発注</button><button class="${!regular?'selected':''}" data-action="order-mode" data-id="emergency">不足分の緊急便</button></div><p class="muted">${regular?'月の仕入れ数量をまとめて契約し、代金を前払いします。生鮮品は期限に合わせて分納されます。':'納品を待てない食材を追加購入します。営業中も注文でき、約2ゲーム時間で届きます。閉店後の発注は翌朝に届きます。'}</p>${regular&&p.regularOrdered?'<p class="notice">今月の通常発注は確定済みです。追加分は緊急便を使い、来月の発注で数量を調整してください。</p>':''}<div class="budget-panel"><label class="field" for="purchaseBudget">今月の仕入予算 <span class="caption">現金 ${money(s.cash)}</span></label><div class="budget-input-row"><span>¥</span><input id="purchaseBudget" type="number" inputmode="numeric" min="0" max="10000000" step="10000" value="${s.purchaseBudget}"><button class="secondary" data-action="budget">設定</button></div><p class="caption">今月使用 ${money(p.purchaseSpent)} / 予算残 ${money(p.budgetRemaining)}</p></div>${regular?'<button class="secondary full-width" data-action="suggest-order">販売計画から数量の目安を入れる</button>':'<p class="notice">緊急便：食材単価15%増 ＋ 配送料1,500円。料金と時間はゲーム用の仮定です。</p>'}<div class="purchase-list">${Object.entries(INGREDIENTS).map(([id,item])=>`<div class="purchase-row"><div class="purchase-info"><strong>${esc(item.name)}</strong><span class="caption">${esc(item.packageLabel)} / ${money((regular?item.cost:Math.ceil(item.cost*1.15))*item.pack)}</span><span class="caption">在庫 ${num(s.inventory[id])}${esc(item.unit)} / 未納 ${num(s.pendingDelivery[id])}</span><small>${regular?(item.deliveryEveryDays<=2?'生鮮品を短期分納':`${item.deliveryEveryDays}日おきの納品計画`):'緊急便で追加'}</small></div><div class="quantity-control"><button data-action="cart-minus" data-id="${id}" aria-label="${esc(item.name)}を1パック減らす" ${(cart[id]||0)>0?'':'disabled'}>−</button><input aria-label="${esc(item.name)}の発注パック数" type="number" inputmode="numeric" min="0" max="999" value="${cart[id]||0}" data-cart="${id}"><button data-action="cart-plus" data-id="${id}" aria-label="${esc(item.name)}を1パック増やす">＋</button></div></div>`).join('')}</div><div class="ledger">${line('食材代金',money(q.ingredientsCost))}${line('配送料',money(q.shipping))}${line('発注合計',money(q.totalCost??q.cost),'','ledger-total')}${line('支払後の現金',money(s.cash-(q.totalCost??q.cost??0)))}</div>${!q.ok&&Object.values(cart).some(v=>v>0)?`<p class="notice">${esc(q.message)}</p>`:''}${(q.storageWarnings||[]).map(w=>`<p class="notice">${esc(w)}</p>`).join('')}<p class="caption">通常発注の回数制限は暦月ごとです。分納前の食材は調理できません。発注代金は未納分と在庫の資産に分かれ、使用・廃棄したときに原価になります。</p><div class="sheet-actions"><button class="primary" data-action="place-order" ${q.ok&&(!regular||p.canRegularOrder)?'':'disabled'}>${money(q.totalCost??q.cost)} の発注を確定</button></div><details class="equipment-detail"><summary>納品予定を確認</summary><div class="delivery-list">${(p.deliveries||[]).slice(0,40).map(d=>`<div><strong>${esc(d.date||d.dueDate||'納品予定')}</strong><span>${esc(d.mode==='emergency'?'緊急便':'通常分納')}</span><small>${esc(`${INGREDIENTS[d.ingredientId]?.name||d.ingredientId} ${d.quantity}${INGREDIENTS[d.ingredientId]?.unit||''} / ${Math.floor(d.minute/60)}:${String(d.minute%60).padStart(2,'0')}`)}</small></div>`).join('')||'<p class="caption">納品待ちの食材はありません。</p>'}</div></details>`);
  }

  function showSources() {
    panel('sources','調査資料とモデルの前提',`<div class="report-heading"><span class="eyebrow">RESEARCHED PRICES, EXPLICIT ASSUMPTIONS</span><h3>数字の根拠を見える形に。</h3></div><p class="muted">調査基準日：2026年12月3日。価格は税込の掲載例を基本にしています。実売・統計・比較用の仮定を分けています。</p><div class="model-notes">${(Array.isArray(MODEL_NOTES)?MODEL_NOTES:Object.values(MODEL_NOTES)).map(note=>`<p>${esc(typeof note==='string'?note:note.text||note.note||`${note.title}：${note.description}`)}</p>`).join('')}</div><div class="source-list">${(Array.isArray(SOURCES)?SOURCES:Object.values(SOURCES)).map(source=>`<a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer"><span>${esc(source.title)}</span><small>${esc(source.note||'')}</small><em>資料を開く ↗</em></a>`).join('')}</div><p class="accounting-note">来店数・広告反応・熟練による品質・価格受容・緊急便の費用と所要時間はゲーム用の仮定です。実際の店舗の売上予測や融資審査を保証するものではありません。</p>`);
  }

  function showManagement(tab='today') {
    if(tab==='summary')tab='today';
    if(tab==='history')tab='month';
    const views={today:showToday,month:showMonth,menu:showMenu,practice:showPractice,marketing:showMarketing,purchase:showPurchase,stock:showInventory,loan:showLoan,staff:showStaff,shop:showShop,sources:showSources};
    (views[tab]||showToday)();
  }

  function confirmExpansion(id) {
    const s=state(), q=sim().getExpansionQuote(id), p=SHOP_SIZES[id];
    show('増床の見積もり',`<div class="report-heading"><span class="eyebrow">MAKE ROOM TO GROW</span><h3>${p.tsubo}坪・${p.seats}席へ。</h3></div><div class="ledger">${(q.items||[]).map(i=>line(i.label,money(i.amount))).join('')}${line('増床に必要な資金',money(q.cost),'','ledger-total')}${line('支払後の現金',money(s.cash-q.cost))}${line('増床後の月額家賃',money(q.monthlyRent))}</div><p class="caption">工事・家具・追加保証金などを積み上げた費用です。新しい借入を増やさず、手元資金から支払います。</p>${q.message?`<p class="notice">${esc(q.message)}</p>`:''}<div class="sheet-actions"><button class="primary" data-action="expand-shop" data-id="${id}" ${q.ok&&state().cash>=q.cost?'':'disabled'}>${money(q.cost)} で拡張する</button><button class="secondary" data-action="management" data-tab="shop">戻る</button></div>`,'expand-confirm');
  }

  function confirmUpgrade(category,id) {
    const item=EQUIPMENT_CATALOG[category][id], q=sim().getUpgradeQuote(category,id);
    show('設備購入の確認',`<div class="report-heading"><span class="eyebrow">INVEST IN THE WORK</span><h3>${esc(equipmentNames[category])}</h3><p>${esc(item.name)}</p></div>${equipmentDetail(item)}<div class="ledger">${line('今回の購入額',money(q.cost))}${line('購入後の現金',money(state().cash-q.cost))}</div><p class="caption">味の安定・速度・容量を改善します。技能とレシピはこれまでの値を引き継ぎます。</p>${q.message?`<p class="notice">${esc(q.message)}</p>`:''}<div class="sheet-actions"><button class="primary" data-action="upgrade-equipment" data-category="${category}" data-id="${id}" ${q.ok&&state().cash>=q.cost?'':'disabled'}>購入して設置する</button><button class="secondary" data-action="management" data-tab="shop">戻る</button></div>`,'upgrade-confirm');
  }

  function handleAction(button) {
    const {action,id,tab,step,category}=button.dataset;
    if(action==='opening-step'){showOpening(Number(step));return true;}
    if(action==='opening-location'){openingPlan.locationId=id;showOpening(0);return true;}
    if(action==='opening-size'){openingPlan.sizeId=id;showOpening(1);return true;}
    if(action==='opening-property'){openingPlan.propertyType=id;showOpening(1);return true;}
    if(action==='opening-equipment'){openingPlan.equipment[category]=id;keepScroll(()=>showOpening(2));return true;}
    if(action==='opening-confirm'){if(openingStep===3){cart={};ctx.beginGame(false,clone(openingPlan));}return true;}
    if(action==='management'){showManagement(tab);return true;}
    if(action==='inventory'){showInventory();return true;}
    if(action==='purchase'){showPurchase();return true;}
    if(action==='order-mode'){orderMode=id;cart={};showPurchase();return true;}
    if(action==='cart-minus'||action==='cart-plus'){cart[id]=Math.max(0,Math.min(999,(cart[id]||0)+(action==='cart-plus'?1:-1)));keepScroll(showPurchase);return true;}
    if(action==='suggest-order'){cart=sim().suggestMonthlyOrder();showPurchase();return true;}
    if(action==='budget'){if(ctx.act(sim().setBudget(Number($('purchaseBudget').value))))showPurchase();return true;}
    if(action==='place-order'){if(ctx.act(sim().placeOrder(cart,orderMode),'cash')){cart={};showPurchase();}return true;}
    if(action==='repay-loan'){if(ctx.act(sim().repayLoan(Number($('repaymentAmount').value)),'cash'))showLoan();return true;}
    if(action==='owner-draw'){if(ctx.act(sim().setOwnerDraw(Number($('ownerDraw').value))))showMonth();return true;}
    if(action==='menu-price'){if(ctx.act(sim().setMenuPrice(id,Number($(`price-${id}`).value))))keepScroll(showMenu);return true;}
    if(action==='menu-toggle'){if(ctx.act(sim().setMenuEnabled(id,!state().menu[id].enabled)))keepScroll(showMenu);return true;}
    if(action==='develop-menu'){if(ctx.act(sim().developMenu(id),'ready'))keepScroll(showMenu);return true;}
    if(action==='practice'){if(ctx.act(sim().practice(id),'ready'))showPractice();return true;}
    if(action==='post-sns'){if(ctx.act(sim().postSNS(),'ready'))showMarketing();return true;}
    if(action==='ad-budget'){if(ctx.act(sim().setAdBudget(Number($('adBudget').value))))showMarketing();return true;}
    if(action==='hire-staff'){if(ctx.act(sim().hireStaff(id),'cash'))showStaff();return true;}
    if(action==='dismiss-staff'){if(ctx.act(sim().dismissStaff(id)))showStaff();return true;}
    if(action==='expand-confirm'){confirmExpansion(id);return true;}
    if(action==='expand-shop'){if(ctx.act(sim().expandShop(id),'cash')){ctx.updateWorld();showShop();}return true;}
    if(action==='upgrade-confirm'){confirmUpgrade(category,id);return true;}
    if(action==='upgrade-equipment'){if(ctx.act(sim().upgradeEquipment(category,id),'cash')){ctx.updateWorld();showShop();}return true;}
    if(action==='simulate-confirm'){
      show('接客工程の自動計算',`<div class="report-heading"><span class="eyebrow">A DAY AT THE CAFE</span><h3>今日の一日を計算します。</h3></div><p>来店・注文・材料消費・調理・配膳・会計を同じシミュレーションで進めます。在庫不足や満席で逃す注文も発生します。</p><p class="caption">手動の移動操作を省略する営業モードです。雇用中のバイトの賃金も発生します。計算後は閉店後の管理画面で止まります。</p>${demandCard()}<div class="sheet-actions"><button class="primary" data-action="simulate-day">この日の営業を計算する</button><button class="secondary" data-action="management" data-tab="today">戻る</button></div>`,'simulate-confirm');return true;
    }
    if(action==='simulate-day'){
      button.disabled=true;button.textContent='接客と会計を計算しています…';
      setTimeout(()=>{try{if(ctx.act(sim().simulateDay(),'ready')){ctx.updateWorld();showToday();}else showToday();}catch(error){console.error(error);ctx.toast('計算を完了できませんでした。現在のデータを確認してください。',false);showToday();}},40);return true;
    }
    if(action==='rest-confirm'){
      show('今日は休業する',`<p>営業せずに一日を終えます。売上とバイトの日額給与は発生しませんが、家賃・固定費・利息は発生します。食品の期限も進みます。</p><div class="sheet-actions"><button class="primary" data-action="rest-day">休業して閉店後へ</button><button class="secondary" data-action="management" data-tab="today">戻る</button></div>`,'rest-confirm');return true;
    }
    if(action==='rest-day'){if(ctx.act(sim().restDay()))showToday();return true;}
    return false;
  }

  function handleChange(target) {
    if(target.hasAttribute('data-report-month')){selectedMonth=target.value;showMonth();return true;}
    if(target.dataset.opening){
      const key=target.dataset.opening;
      let value=Number(target.value);
      if(!Number.isFinite(value))return true;
      if(key==='ownCapital')value=Math.max(0,Math.min(100000000,Math.floor(value)));
      openingPlan[key]=value;keepScroll(()=>showOpening(openingStep));return true;
    }
    if(target.dataset.cart){cart[target.dataset.cart]=Math.max(0,Math.min(999,Math.floor(Number(target.value)||0)));keepScroll(showPurchase);return true;}
    if(target.dataset.staffHours){if(ctx.act(sim().setStaffHours(target.dataset.staffHours,Number(target.value))))showStaff();return true;}
    return false;
  }

  return {showOpening,showManagement,showInventory,showPurchase,showLoan,showStaff,showShop,handleAction,handleChange,resetCart(){cart={};selectedMonth=null;},refresh(){showManagement(currentTab);}};
}
