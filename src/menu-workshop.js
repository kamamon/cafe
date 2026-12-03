import { MENU, INGREDIENTS } from './economy-data.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = value => `${Number(value) < 0 ? '−' : ''}¥${Math.abs(Math.round(Number(value) || 0)).toLocaleString('ja-JP')}`;
const num = value => (Number(value) || 0).toLocaleString('ja-JP', { maximumFractionDigits: 1 });
const isSet = item => item?.type === 'set';

/** Presentation state only. Recipes, price checks and writes live in CafeSimulation. */
export function createMenuWorkshop({ ctx, panel, keepScroll, showPractice }) {
  let view = 'mine';
  let search = '';
  let category = 'all';
  let setDraft = null;
  let signatureDraft = null;
  let practiceMenu = 'latte';
  const sim = () => ctx.getSim();
  const state = () => sim().state;
  const catalog = () => sim().getMenuCatalog?.() ?? MENU;
  const getMenu = id => sim().getMenu?.(id) ?? catalog().find(item => item.id === id);
  const details = id => sim().getMenuDetails(id);
  const editable = () => ['prep', 'closed'].includes(state().phase);
  const $ = id => document.getElementById(id);
  const learned = () => catalog().filter(item => !isSet(item) && state().menu[item.id]?.unlocked);
  const managedCount = () => catalog().filter(item => item.custom || isSet(item)).length;
  const phaseNote = () => editable() ? '' : '<p class="notice">営業中は内容・価格を変更できません。開店前か閉店後に編集してください。</p>';
  const ingredients = (item, multiplier = 1) => Object.entries(item.recipe ?? {}).map(([id, amount]) => `${INGREDIENTS[id]?.name ?? id} ${num(amount * multiplier)}${INGREDIENTS[id]?.unit ?? ''}`).join(' / ');
  const line = (name, value) => `<div><span>${esc(name)}</span><strong>${value}</strong></div>`;

  function recipeCard(item) {
    const current = state().menu[item.id];
    const d = details(item.id);
    if (!current || !d) return '';
    const custom = !!item.custom && !isSet(item);
    const componentMarkup = isSet(item) ? `<ul class="set-components">${item.components.map(part => `<li><span>${esc(getMenu(part.menuId)?.name ?? '商品')}</span><strong>× ${part.quantity}</strong></li>`).join('')}</ul>` : '';
    const canDevelop = !isSet(item) && state().phase === 'closed' && state().afterHoursMinutes >= 60 && current.recipeLevel < 100;
    const normalPrice = isSet(item) ? item.components.reduce((sum, part) => sum + (state().menu[part.menuId]?.price ?? 0) * part.quantity, 0) : 0;
    const kind = isSet(item) ? 'SET MENU' : item.station === 'coffee' ? 'DRINK' : 'FOOD';
    const headline = current.unlocked ? current.enabled ? '販売中' : '販売休止' : current.development ? `開発 ${current.development}%` : '開発候補';
    const priceMax = isSet(item) ? 20000 : 5000;
    return `<article class="product-card workshop-product">
      <div class="product-title">${ctx.menuMark(item.id)}<div><span class="eyebrow">${kind}${custom ? ' · SIGNATURE' : ''}</span><h4>${esc(item.name)}</h4><span class="status-badge">${headline}</span></div></div>
      <p class="muted">${esc(item.description)}</p>
      ${custom && item.baseMenuId ? `<p class="caption">ベース：${esc(getMenu(item.baseMenuId)?.name ?? item.baseMenuId)}</p>` : ''}
      ${componentMarkup}
      <div class="product-metrics"><span>材料原価 <strong>${money(d.ingredientCost)}</strong></span><span>${isSet(item) ? '単品合計' : '販売価格'} <strong>${money(isSet(item) ? normalPrice : current.price)}</strong></span></div>
      ${current.unlocked ? `<div class="workshop-quality"><span>品質 ${num(d.quality)}</span><span>価格受容 ${num(d.acceptance * 100)}%</span><span>販売 ${num(current.salesCount)}${isSet(item) ? 'セット' : '食'}</span></div>
        <details class="workshop-edit"><summary>価格・販売条件を開く</summary>
          <label class="field" for="price-${item.id}">販売価格 / ${isSet(item) ? '1セット' : '1食'}（税込）</label>
          <div class="budget-input-row"><span>¥</span><input id="price-${item.id}" type="number" min="100" max="${priceMax}" step="10" inputmode="numeric" value="${current.price}" ${editable() ? '' : 'disabled'}><button class="secondary" data-action="workshop-price" data-id="${item.id}" ${editable() ? '' : 'disabled'}>設定</button></div>
          <p class="caption">材料差益 ${money(current.price - d.ingredientCost)} / 納得価格の目安 ${money(d.fairPrice)} / 調理可能 ${sim().availableServings(item.id)}${isSet(item) ? 'セット' : '食'}</p>
          <div class="workshop-buttons"><button class="secondary" data-action="workshop-toggle" data-id="${item.id}" ${editable() ? '' : 'disabled'}>${current.enabled ? '販売を休止' : '販売を再開'}</button>
          ${isSet(item) ? `<button class="secondary" data-action="set-edit" data-id="${item.id}" ${editable() ? '' : 'disabled'}>セットを編集</button>` : `<button class="secondary" data-action="workshop-develop" data-id="${item.id}" ${canDevelop ? '' : 'disabled'}>レシピを改良</button>`}</div>
          ${!isSet(item) ? `<p class="caption">改良1回：閉店後60分・${money(item.developmentCost)}・試作2食分。レシピ完成度 ${num(current.recipeLevel)} / 100。</p>` : '<p class="caption">セットは全構成品を調理して配膳します。品質は構成品の出来栄えを反映します。</p>'}
          ${custom || isSet(item) ? `<button class="text-button workshop-remove" data-action="menu-remove-confirm" data-id="${item.id}" ${editable() ? '' : 'disabled'}>この商品を削除</button>` : ''}
        </details>` : `<p class="caption">開発1回：閉店後60分・${money(item.developmentCost)}・試作2食分。2回で販売できます。</p><p class="workshop-materials">試作に必要：${esc(ingredients(item, 2))}</p><div class="workshop-buttons"><button class="primary" data-action="workshop-develop" data-id="${item.id}" ${canDevelop ? '' : 'disabled'}>${current.development ? '開発を進める' : '開発する'}</button><button class="secondary" data-action="purchase">材料を発注</button></div>`}
      ${!isSet(item) ? `<button class="secondary full-width workshop-demo" data-action="craft-demo" data-id="${item.id}">作り方を体験</button>` : ''}
    </article>`;
  }

  function showMenu() {
    const all = catalog();
    const normalized = search.trim().toLocaleLowerCase('ja-JP');
    const items = all.filter(item => {
      const current = state().menu[item.id];
      if (!current) return false;
      if (view === 'sets' && !isSet(item)) return false;
      if (view === 'mine' && (isSet(item) || !current.unlocked)) return false;
      if (view === 'library' && (isSet(item) || item.custom)) return false;
      if (category !== 'all' && !isSet(item) && item.station !== category) return false;
      return !normalized || `${item.name} ${item.description}`.toLocaleLowerCase('ja-JP').includes(normalized);
    });
    const baseCount = all.filter(item => !isSet(item) && !item.custom).length;
    const ownedCount = learned().length;
    const setCount = all.filter(isSet).length;
    panel('menu', 'メニュー工房', `<div class="report-heading"><span class="eyebrow">YOUR MENU, YOUR CAFE</span><h3>一杯から、セットまで。</h3></div>
      <p class="muted">${baseCount}品のレシピを開発し、名前と値段を決めた看板商品やセットへ育てましょう。</p>
      ${phaseNote()}
      <div class="workshop-segments" role="group" aria-label="メニューの表示"><button class="${view === 'mine' ? 'selected' : ''}" data-action="menu-view" data-id="mine" aria-pressed="${view === 'mine'}">お店の単品 <span>${ownedCount}</span></button><button class="${view === 'library' ? 'selected' : ''}" data-action="menu-view" data-id="library" aria-pressed="${view === 'library'}">レシピ図鑑 <span>${baseCount}</span></button><button class="${view === 'sets' ? 'selected' : ''}" data-action="menu-view" data-id="sets" aria-pressed="${view === 'sets'}">セット <span>${setCount}</span></button></div>
      <div class="workshop-tools"><label class="field" for="menuSearch">商品を検索<input id="menuSearch" type="search" maxlength="80" placeholder="ラテ、トーストなど" value="${esc(search)}"></label><button class="secondary" data-action="menu-search">検索</button><label class="field" for="menuCategory">種類<select id="menuCategory" data-menu-category><option value="all" ${category === 'all' ? 'selected' : ''}>すべて</option><option value="coffee" ${category === 'coffee' ? 'selected' : ''}>ドリンク</option><option value="kitchen" ${category === 'kitchen' ? 'selected' : ''}>フード</option></select></label></div>
      <div class="workshop-create"><button class="secondary" data-action="signature-new" ${editable() && ownedCount && managedCount() < 40 ? '' : 'disabled'}>看板商品をつくる</button><button class="primary" data-action="set-new" ${editable() && ownedCount >= 2 && managedCount() < 40 ? '' : 'disabled'}>セットをつくる</button></div>
      ${view === 'library' ? '<p class="caption">販売前の商品も、無料の操作体験で作り方を試せます。体験では在庫・熟練度・売上は変わりません。</p>' : ''}
      ${view === 'sets' ? '<p class="notice">開発済みの単品2〜3種類を組み合わせます。1種類につき1〜2点、合計4点まで。ドリンク台と調理台で、それぞれの構成品を作ります。</p>' : ''}
      <div class="product-list workshop-list">${items.map(recipeCard).join('') || `<div class="empty-state"><p>${search ? '条件に合う商品がありません。' : view === 'sets' ? 'まだセット商品はありません。' : 'この表示の商品はありません。'}</p><span class="caption">${view === 'sets' ? 'たとえばコーヒーとトーストで、モーニングセットをつくれます。' : 'レシピ図鑑や種類・検索条件を確認してください。'}</span></div>`}</div>
      <p class="accounting-note">看板商品・セットは合計40件まで保存できます。材料差益は家賃・人件費などを引く前の金額です。売上は会計完了時に入金されます。</p>`);
  }

  function newSet() {
    const products = learned();
    const first = products.find(item => item.station === 'coffee') ?? products[0];
    const second = products.find(item => item.station === 'kitchen' && item.id !== first?.id) ?? products.find(item => item.id !== first?.id);
    if (!first || !second) { ctx.toast('開発済みの単品が2種類必要です。', false); return; }
    const normal = state().menu[first.id].price + state().menu[second.id].price;
    let name = 'モーニングセット'; let suffix = 2;
    while (catalog().some(item => item.name === name)) name = `モーニングセット ${suffix++}`;
    setDraft = { id: null, name, components: [{ menuId: first.id, quantity: 1 }, { menuId: second.id, quantity: 1 }], price: Math.max(100, Math.floor((normal - 100) / 10) * 10) };
    showSetEditor();
  }

  function readSetInputs() {
    if (!setDraft) return;
    if ($('setName')) setDraft.name = $('setName').value;
    if ($('setPrice')) setDraft.price = Number($('setPrice').value);
    setDraft.components.forEach((part, index) => {
      if ($(`setComponent-${index}`)) part.menuId = $(`setComponent-${index}`).value;
      if ($(`setQuantity-${index}`)) part.quantity = Number($(`setQuantity-${index}`).value);
    });
  }

  function setDraftInfo() {
    const totalUnits = setDraft.components.reduce((sum, part) => sum + part.quantity, 0);
    const duplicate = new Set(setDraft.components.map(part => part.menuId)).size !== setDraft.components.length;
    const normal = setDraft.components.reduce((sum, part) => sum + (state().menu[part.menuId]?.price ?? 0) * part.quantity, 0);
    const cost = setDraft.components.reduce((sum, part) => sum + (details(part.menuId)?.ingredientCost ?? 0) * part.quantity, 0);
    const priceValid = Number.isSafeInteger(setDraft.price) && setDraft.price >= 100 && setDraft.price <= 20000;
    const invalid = !setDraft.name.trim() || setDraft.name.trim().length > 32 || duplicate || totalUnits > 4 || !priceValid;
    const warning = duplicate ? '同じ商品を重複して選ばず、数量を変更してください。' : totalUnits > 4 ? '1セットの合計数量は4点までです。' : !priceValid ? '価格は100〜20,000円の整数で入力してください。' : setDraft.price < cost ? '材料原価を下回る価格です。販売するほど材料差益がマイナスになります。' : '';
    return { totalUnits, normal, cost, invalid, warning };
  }

  function setPreview() {
    const { totalUnits, normal, cost, warning } = setDraftInfo();
    return `<div class="ledger">${line('単品価格の合計', money(normal))}${line('セットの材料原価', money(cost))}${line('単品合計との差', `${setDraft.price <= normal ? '割引 ' : '上乗せ '}${money(Math.abs(normal - setDraft.price))}`)}${line('1セットの材料差益', money(setDraft.price - cost))}${line('1人分の品数', `${totalUnits}点`)}</div>${warning ? `<p class="notice">${esc(warning)}</p>` : ''}`;
  }

  function showSetEditor() {
    if (!setDraft) return newSet();
    const products = learned();
    const { invalid } = setDraftInfo();
    panel('menu', setDraft.id ? 'セットを編集' : 'セットをつくる', `<div class="report-heading"><span class="eyebrow">BUILD A COMBINATION</span><h3>一緒に頼みたくなる組み合わせ。</h3></div>${phaseNote()}
      <p class="muted">構成品の材料・調理工程はそのまま必要です。注文時にセット価格を確定し、全品がそろってから配膳します。</p>
      <label class="field" for="setName">セット名（32文字まで）<input id="setName" type="text" maxlength="32" value="${esc(setDraft.name)}" data-set-draft ${editable() ? '' : 'disabled'}></label>
      <div class="set-editor-components">${setDraft.components.map((part, index) => `<section class="set-editor-row"><label class="field" for="setComponent-${index}">商品 ${index + 1}<select id="setComponent-${index}" data-set-draft ${editable() ? '' : 'disabled'}>${products.map(item => `<option value="${esc(item.id)}" ${part.menuId === item.id ? 'selected' : ''}>${esc(item.name)} · ${money(state().menu[item.id].price)}</option>`).join('')}</select></label><label class="field" for="setQuantity-${index}">数量<select id="setQuantity-${index}" data-set-draft ${editable() ? '' : 'disabled'}><option value="1" ${part.quantity === 1 ? 'selected' : ''}>1点</option><option value="2" ${part.quantity === 2 ? 'selected' : ''}>2点</option></select></label>${setDraft.components.length > 2 ? `<button class="text-button" data-action="set-remove-component" data-index="${index}" ${editable() ? '' : 'disabled'}>この枠を外す</button>` : ''}</section>`).join('')}</div>
      ${setDraft.components.length < 3 ? `<button class="secondary full-width" data-action="set-add-component" ${editable() && products.length > setDraft.components.length ? '' : 'disabled'}>3品目を追加</button>` : ''}
      <label class="field workshop-price-field" for="setPrice">1人分のセット価格（税込）<input id="setPrice" type="number" inputmode="numeric" min="100" max="20000" step="10" value="${setDraft.price}" data-set-draft ${editable() ? '' : 'disabled'}></label>
      <div id="setPreview" aria-live="polite">${setPreview()}</div><p class="caption">各構成品は1〜2点、合計4点まで。セットの中に別のセットは入れられません。売り切れの構成品があるとセットも作れません。</p>
      <div class="sheet-actions"><button id="setSaveButton" class="primary" data-action="set-save" ${editable() && !invalid ? '' : 'disabled'}>${setDraft.id ? '変更を保存する' : 'セットを追加する'}</button><button class="secondary" data-action="menu-view" data-id="sets">戻る</button></div>`);
  }

  function showSignatureEditor() {
    const products = learned();
    if (!products.length) { ctx.toast('開発済みの単品が必要です。', false); return; }
    signatureDraft ??= { name: '', baseMenuId: products[0].id, price: state().menu[products[0].id].price };
    const base = getMenu(signatureDraft.baseMenuId) ?? products[0];
    const d = details(base.id);
    panel('menu', '看板商品をつくる', `<div class="report-heading"><span class="eyebrow">YOUR HOUSE SPECIAL</span><h3>覚えたレシピに、お店らしい名前を。</h3></div>${phaseNote()}<p class="muted">開発済み商品の材料・作り方を引き継ぎます。名前と販売価格を決め、追加後に独立してレシピを改良できます。</p>
      <label class="field" for="signatureBase">ベースにするレシピ<select id="signatureBase" data-signature-draft ${editable() ? '' : 'disabled'}>${products.map(item => `<option value="${esc(item.id)}" ${signatureDraft.baseMenuId === item.id ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}</select></label>
      <label class="field" for="signatureName">商品名（32文字まで）<input id="signatureName" type="text" maxlength="32" placeholder="こもれびブレンドなど" value="${esc(signatureDraft.name)}" data-signature-draft ${editable() ? '' : 'disabled'}></label>
      <label class="field" for="signaturePrice">販売価格（税込）<input id="signaturePrice" type="number" inputmode="numeric" min="100" max="5000" step="10" value="${signatureDraft.price}" data-signature-draft ${editable() ? '' : 'disabled'}></label>
      <div id="signaturePreview" class="ledger" aria-live="polite">${line('材料原価', money(d.ingredientCost))}${line('材料差益', money(signatureDraft.price - d.ingredientCost))}${line('引き継ぐレシピ完成度', num(state().menu[base.id].recipeLevel))}</div><p class="workshop-materials">材料：${esc(ingredients(base))}</p>
      <p class="caption">名前の変更だけで品質や価格への納得感が上がることはありません。材料と作り方はベースの商品と同じです。</p><div class="sheet-actions"><button class="primary" data-action="signature-save" ${editable() ? '' : 'disabled'}>看板商品を追加する</button><button class="secondary" data-action="menu-view" data-id="mine">戻る</button></div>`);
  }

  function readSignatureInputs() {
    if (!signatureDraft) return;
    if ($('signatureName')) signatureDraft.name = $('signatureName').value;
    if ($('signatureBase')) signatureDraft.baseMenuId = $('signatureBase').value;
    if ($('signaturePrice')) signatureDraft.price = Number($('signaturePrice').value);
  }

  function practiceSection() {
    const products = learned();
    if (!products.some(item => item.id === practiceMenu)) practiceMenu = products[0]?.id ?? 'latte';
    const active = state().craftPractice;
    const selected = getMenu(practiceMenu);
    const canStart = state().phase === 'closed' && state().afterHoursMinutes >= 30 && !active && selected && sim().availableServings(practiceMenu) > 0;
    return `<section class="workshop-practice"><span class="eyebrow">HANDS-ON PRACTICE</span><h4>作って覚える、30分。</h4><p>実際に工程を操作し、出来栄えに応じて技能を磨きます。開始時に30分と1食分の材料を使います。</p>
      ${active ? `<p class="notice">途中の調理練習があります。時間と材料は使用済みです。</p><button class="primary full-width" data-action="craft-practice-resume">練習の続きをする</button><button class="text-button full-width" data-action="craft-practice-cancel-confirm">今回の練習を中止する</button>` : `<label class="field" for="craftPracticeMenu">練習する商品<select id="craftPracticeMenu" data-craft-practice-menu>${products.map(item => `<option value="${esc(item.id)}" ${practiceMenu === item.id ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}</select></label><p class="caption">${selected ? `必要な材料：${esc(ingredients(selected))}` : '開発済みの商品が必要です。'}</p><button class="primary full-width" data-action="craft-practice" data-id="${esc(practiceMenu)}" ${canStart ? '' : 'disabled'}>材料を使って練習する · 30分</button>`}
      <button class="secondary full-width" data-action="craft-demo" data-id="${esc(practiceMenu)}">無料の操作体験</button><p class="caption">操作体験は在庫・持ち時間・熟練度を変えません。</p></section>`;
  }

  function handleAction(button) {
    const { action, id } = button.dataset;
    if (action === 'menu-view') { view = ['mine', 'library', 'sets'].includes(id) ? id : 'mine'; setDraft = null; signatureDraft = null; showMenu(); return true; }
    if (action === 'menu-search') { search = $('menuSearch')?.value ?? ''; showMenu(); return true; }
    if (action === 'workshop-price') { if (ctx.act(sim().setMenuPrice(id, Number($(`price-${id}`).value)))) { ctx.updateWorld(); keepScroll(showMenu); } return true; }
    if (action === 'workshop-toggle') { if (ctx.act(sim().setMenuEnabled(id, !state().menu[id].enabled))) { ctx.updateWorld(); keepScroll(showMenu); } return true; }
    if (action === 'workshop-develop') { if (ctx.act(sim().developMenu(id), 'ready')) keepScroll(showMenu); return true; }
    if (action === 'signature-new') { signatureDraft = null; showSignatureEditor(); return true; }
    if (action === 'signature-save') {
      readSignatureInputs();
      if (ctx.act(sim().createCustomMenu(signatureDraft), 'ready')) { signatureDraft = null; view = 'mine'; search = ''; category = 'all'; ctx.updateWorld(); showMenu(); }
      return true;
    }
    if (action === 'set-new') { newSet(); return true; }
    if (action === 'set-edit') { const item = getMenu(id); if (isSet(item)) { setDraft = { id, name: item.name, price: state().menu[id].price, components: item.components.map(part => ({ ...part })) }; showSetEditor(); } return true; }
    if (action === 'set-add-component') {
      readSetInputs(); const extra = learned().find(item => !setDraft.components.some(part => part.menuId === item.id));
      if (extra && setDraft.components.length < 3) setDraft.components.push({ menuId: extra.id, quantity: 1 });
      keepScroll(showSetEditor); return true;
    }
    if (action === 'set-remove-component') { readSetInputs(); if (setDraft.components.length > 2) setDraft.components.splice(Number(button.dataset.index), 1); keepScroll(showSetEditor); return true; }
    if (action === 'set-save') {
      readSetInputs(); const { id: draftId, ...input } = setDraft;
      const result = draftId ? sim().updateSetMenu(draftId, input) : sim().createSetMenu(input);
      if (ctx.act(result, 'ready')) { setDraft = null; view = 'sets'; search = ''; category = 'all'; ctx.updateWorld(); showMenu(); }
      return true;
    }
    if (action === 'menu-remove-confirm') {
      const item = getMenu(id); if (!item || !(item.custom || isSet(item))) return true;
      ctx.openSheet('商品を削除する', `<h3>${esc(item.name)}</h3><p class="muted">この商品の登録を削除します。ほかの商品やセットで使っている間は削除できません。販売を止めるだけなら「販売を休止」を選べます。</p><div class="sheet-actions"><button class="danger" data-action="menu-remove" data-id="${esc(id)}">この商品を削除</button><button class="secondary" data-action="menu-view" data-id="${isSet(item) ? 'sets' : 'mine'}">戻る</button></div>`, 'menu-remove'); return true;
    }
    if (action === 'menu-remove') { if (ctx.act(sim().removeCustomMenu(id))) { ctx.updateWorld(); showMenu(); } return true; }
    if (action === 'craft-demo') { ctx.openCraftDemo?.(id); return true; }
    if (action === 'craft-practice') { ctx.openCraftPractice?.(id); return true; }
    if (action === 'craft-practice-resume') { ctx.resumeCraftPractice?.(); return true; }
    if (action === 'craft-practice-cancel-confirm') {
      ctx.openSheet('調理練習を中止する', '<p>途中の工程を終了します。材料・使った30分は戻りません。</p><div class="sheet-actions"><button class="danger" data-action="craft-practice-cancel">練習を中止する</button><button class="secondary" data-action="management" data-tab="practice">練習画面へ戻る</button></div>', 'practice-cancel');
      return true;
    }
    if (action === 'craft-practice-cancel') { if (ctx.act(sim().cancelCraftPractice())) showPractice(); return true; }
    return false;
  }

  function handleChange(target) {
    if (target.hasAttribute('data-menu-category')) { category = target.value; search = $('menuSearch')?.value ?? search; showMenu(); return true; }
    if (target.id === 'menuSearch') { search = target.value; return true; }
    if (target.hasAttribute('data-set-draft')) {
      readSetInputs();
      if (target.tagName === 'SELECT') keepScroll(showSetEditor);
      else {
        if ($('setPreview')) $('setPreview').innerHTML = setPreview();
        if ($('setSaveButton')) $('setSaveButton').disabled = !editable() || setDraftInfo().invalid;
      }
      return true;
    }
    if (target.hasAttribute('data-signature-draft')) {
      readSignatureInputs();
      if (target.tagName === 'SELECT') keepScroll(showSignatureEditor);
      else if ($('signaturePreview')) {
        const d = details(signatureDraft.baseMenuId);
        $('signaturePreview').innerHTML = `${line('材料原価', money(d.ingredientCost))}${line('材料差益', money(signatureDraft.price - d.ingredientCost))}${line('引き継ぐレシピ完成度', num(state().menu[signatureDraft.baseMenuId].recipeLevel))}`;
      }
      return true;
    }
    if (target.hasAttribute('data-craft-practice-menu')) { practiceMenu = target.value; keepScroll(showPractice); return true; }
    return false;
  }

  return { showMenu, practiceSection, handleAction, handleChange, reset() { view = 'mine'; search = ''; category = 'all'; setDraft = null; signatureDraft = null; practiceMenu = 'latte'; } };
}
