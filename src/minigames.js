import { getCraftProfile, getCraftSteps, scoreTarget, scoreAlignment, gradeScore, tracePoints, isTraceHit, checkoutAmounts, CRAFT_RECIPE_NOTE } from './craft-profiles.js';
import './minigames.css';

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const yen = n => `¥${Math.round(n).toLocaleString('ja-JP')}`;
const rounded = (value, precision = 0) => Number(value).toFixed(precision);
const LABELS = { cook:'一杯ずつ、丁寧に。', practice:'閉店後の実技練習', demo:'操作体験', service:'気持ちのよい接客を。' };
const STAIN_POINTS = [[23,26],[58,22],[77,45],[33,57],[57,71],[19,77]];

function sceneSvg(step) {
  const v = step.visual;
  const steam = `<g class="mini-svg-steam" fill="none" stroke="#c9d8d0" stroke-width="3" stroke-linecap="round"><path d="M157 57q-11-12 0-24t0-18"/><path d="M182 54q-11-12 0-24t0-18"/><path d="M205 57q-11-12 0-24t0-18"/></g>`;
  const cup = `<ellipse cx="180" cy="195" rx="89" ry="17" fill="#ced4c5"/><ellipse cx="180" cy="186" rx="69" ry="14" fill="#fffaf1"/><path d="M229 115h12c34 0 34 49 0 49h-12" fill="none" stroke="#f7f1e5" stroke-width="15"/><path d="M118 103h119l-12 69q-45 24-94 0z" fill="#fbf7e9"/><path d="M125 121h105l-8 45q-43 22-89 0z" fill="${v==='matcha'?'#8caa66':v==='yogurt'?'#f9f0d5':v==='tea'?'#be7c3c':'#a76b43'}"/><ellipse cx="178" cy="103" rx="60" ry="17" fill="#e3d6bf"/><ellipse cx="178" cy="103" rx="51" ry="12" fill="${v==='matcha'?'#83a45c':v==='yogurt'?'#fff8df':v==='tea'?'#b87430':'#845135'}"/><path class="mini-latte-heart" d="M178 112c-21-11-30-18-21-24 9-6 21 5 21 5s13-11 22-5c9 6 0 14-22 24z" fill="#f8ebcc"/>`;
  const pitcher = `<ellipse cx="182" cy="204" rx="88" ry="13" fill="#cdd5c8"/><path d="M224 100h19q36 1 28 45t-40 28" fill="none" stroke="#8b9e95" stroke-width="12"/><path d="M119 83l95-8 26 18-11 101q-53 24-106 0z" fill="#aebfb5"/><path d="M126 86l83-7 20 18-10 88q-43 17-88 0z" fill="#dce5dd"/><path d="M130 132h94l-5 53q-43 17-88 0z" fill="#fff8df"/><ellipse cx="174" cy="132" rx="47" ry="10" fill="#fffdf2"/><path d="M239 16h28v29l-40 49-18 45" fill="none" stroke="#607e72" stroke-width="10" stroke-linecap="round"/><circle class="mini-bubble" cx="155" cy="132" r="5" fill="#fff"/><circle class="mini-bubble" cx="179" cy="127" r="3" fill="#fff"/><circle class="mini-bubble" cx="197" cy="135" r="6" fill="#fff"/>`;
  let art;
  if (['pitcher','steam'].includes(v)) art = pitcher + (v==='steam'?steam:'');
  else if (v==='grinder'||v==='beans') art = `<ellipse cx="180" cy="210" rx="92" ry="12" fill="#ccd6c8"/><path d="M125 45h110l-18 73h-73z" fill="#d4e1d8" stroke="#7e9a8b" stroke-width="3"/><path d="M137 66h86l-12 45h-62z" fill="#8a6042"/><g fill="#b78b5e"><ellipse cx="157" cy="78" rx="8" ry="5" transform="rotate(-20 157 78)"/><ellipse cx="184" cy="92" rx="8" ry="5"/><ellipse cx="203" cy="74" rx="8" ry="5"/><ellipse cx="161" cy="100" rx="8" ry="5"/></g><rect x="141" y="116" width="76" height="78" rx="14" fill="#355c49"/><rect x="120" y="193" width="121" height="14" rx="6" fill="#284b3a"/><circle cx="180" cy="150" r="22" fill="#d8b170"/><path data-dial d="M180 150v-16" stroke="#224d3c" stroke-width="4" stroke-linecap="round"/><path d="M205 163h28v14h-28" fill="#b5c4b8"/>`;
  else if (v==='tamper') art = `<ellipse cx="178" cy="202" rx="92" ry="13" fill="#d5c8ae"/><path d="M216 160l74 25" stroke="#3e5e4a" stroke-width="17" stroke-linecap="round"/><ellipse cx="170" cy="165" rx="61" ry="24" fill="#a7b7ab"/><ellipse cx="170" cy="158" rx="51" ry="19" fill="#73503b"/><g data-tamper><path d="M153 80q-16-37 17-39t18 39l-5 35h-25z" fill="#6e4930"/><rect x="125" y="115" width="91" height="18" rx="7" fill="#d4dfd5"/><ellipse cx="170" cy="133" rx="45" ry="10" fill="#81958a"/></g>`;
  else if (v==='espresso'||v==='portafilter') art = `<rect x="66" y="39" width="228" height="156" rx="18" fill="#315844"/><rect x="83" y="57" width="194" height="56" rx="8" fill="#e5d5b4"/><circle cx="114" cy="84" r="13" fill="#829b86"/><circle cx="248" cy="84" r="10" fill="#c99e5d"/><rect x="142" y="110" width="75" height="16" rx="5" fill="#98b0a0"/><rect x="163" y="126" width="31" height="10" fill="#b7cabe"/><g class="mini-coffee-stream" stroke="#8a5434" stroke-width="3"><path d="M172 137v28"/><path d="M185 137v28"/></g><path d="M151 164h57l-6 28q-22 10-44 0z" fill="#fff7e4"/><ellipse cx="179" cy="164" rx="29" ry="8" fill="#b07b4d"/><rect x="84" y="204" width="193" height="10" rx="5" fill="#a6bbae"/><path d="M103 208h154" stroke="#6e8b78" stroke-width="2"/>`;
  else if (['toast','french','sandwich'].includes(v)) art = `<ellipse cx="180" cy="186" rx="111" ry="31" fill="#d1d4c2"/><ellipse cx="180" cy="172" rx="103" ry="34" fill="#fff9e9"/><path d="M102 87q-12-35 26-40h91q41 4 34 40v73q-75 30-151 0z" fill="#bb7d41"/><path d="M112 91q-9-29 20-32h82q31 3 27 31v63q-63 25-129 0z" fill="#e3bb71"/><g class="mini-toast-marks" fill="#af743c" opacity=".6"><ellipse cx="149" cy="105" rx="13" ry="9"/><ellipse cx="204" cy="130" rx="16" ry="11"/><ellipse cx="165" cy="148" rx="12" ry="7"/></g><path d="M151 97l35-8 24 20-37 11z" fill="#ffdf89"/>`;
  else if (v==='cake') art = `<ellipse cx="182" cy="187" rx="106" ry="26" fill="#d4d6c3"/><ellipse cx="180" cy="177" rx="102" ry="26" fill="#fff9e9"/><path d="M106 151l124-49 18 56-102 29z" fill="#e8c47b"/><path d="M106 105l101-52 41 59-102 29z" fill="#fff0c2"/><path d="M106 105l40 36v46l-40-36z" fill="#d8a651"/><path d="M146 141l102-29v46l-102 29z" fill="#f4dfa1"/><circle cx="195" cy="88" r="13" fill="#b54c43"/><path d="M192 74q11-16 19-9" fill="none" stroke="#4b7d4c" stroke-width="5"/>`;
  else if (v==='salad') art = `<ellipse cx="180" cy="190" rx="108" ry="23" fill="#d4d7c6"/><path d="M82 111h196q-9 83-98 84t-98-84z" fill="#f6f1db"/><ellipse cx="180" cy="112" rx="96" ry="34" fill="#86a873"/><g fill="#b0c88a"><ellipse cx="130" cy="108" rx="29" ry="18" transform="rotate(-24 130 108)"/><ellipse cx="209" cy="96" rx="34" ry="16" transform="rotate(15 209 96)"/><ellipse cx="181" cy="124" rx="34" ry="17"/></g><g fill="#c76b4c"><circle cx="146" cy="91" r="11"/><circle cx="220" cy="117" r="12"/></g>`;
  else if (v==='iced') art = `<ellipse cx="179" cy="211" rx="69" ry="11" fill="#cbd6ce"/><path d="M127 52h103l-13 147q-38 17-76 0z" fill="#d9e6df" stroke="#a7bfb0" stroke-width="3"/><path d="M136 88h85l-11 106q-31 13-62 0z" fill="#c6a77c"/><g fill="#f6f9ee" opacity=".7" stroke="#bfd6c7"><rect x="145" y="81" width="27" height="28" rx="4" transform="rotate(-15 158 95)"/><rect x="180" y="111" width="28" height="26" rx="4" transform="rotate(20 194 124)"/><rect x="152" y="148" width="28" height="26" rx="4" transform="rotate(-6 166 161)"/></g><path d="M196 9l-21 166" stroke="#5f8877" stroke-width="7"/>`;
  else if (v==='drip') art = `<ellipse cx="181" cy="210" rx="83" ry="12" fill="#cdd7cb"/><path d="M128 125h106l-16 72q-40 20-75 0z" fill="#e1ebe1" stroke="#b2c4b5" stroke-width="3"/><path d="M140 169h80l-5 24q-35 17-68 0z" fill="#8d5a37"/><path d="M110 70h140l-52 62h-36z" fill="#f7efe1" stroke="#bacdbd" stroke-width="3"/><ellipse cx="180" cy="70" rx="70" ry="17" fill="#a17951"/><path d="M178 129v32" stroke="#a47845" stroke-width="3"/>`;
  else art = cup + (['tea','cocoa','matcha'].includes(v)?steam:'');
  return `<svg viewBox="0 0 360 240" aria-hidden="true" class="mini-scene-svg"><ellipse cx="180" cy="221" rx="144" ry="11" fill="#304a3410"/>${art}</svg>`;
}

/** Controlled, DOM-only mini-games. Accepted stage results are persisted by the caller. */
export function createMiniGameUI(defaults = {}) {
  const host = defaults.mount || document.createElement('div');
  const ownsHost = !defaults.mount;
  host.classList.add('mini-overlay'); host.hidden = true;
  if (ownsHost) document.body.append(host);
  let session = null, stage = null, frame = 0, previousTime = 0, lastFocus = null, destroyed = false;
  const q = selector => host.querySelector(selector);
  const updateText = (selector, text) => { const el=q(selector); if(el&&el.textContent!==text)el.textContent=text; };
  const announce = message => updateText('[data-mini-status]', message);
  const pointOf = (event, board) => { const r=board.getBoundingClientRect(); return {x:clamp((event.clientX-r.left)/r.width*100,0,100),y:clamp((event.clientY-r.top)/r.height*100,0,100)}; };
  const callback = name => session?.options[name] || defaults[name];

  function createStage() {
    const step=session.steps[session.index];
    stage = { value:step.kind==='dial'?24:0, elapsed:0, active:false, stopped:false, holding:false,
      pointerId:null, position:{x:22,y:76}, points:tracePoints(step.pattern), progress:0, errors:0,
      cleaned:new Set(), choiceIndex:0, change:0, attempts:0, temp:5, depth:20, texture:0, steamTime:0,
      started:false, busy:false, status:'' };
  }
  function header() {
    const o=session.options, s=session.steps[session.index];
    return `<header class="mini-header"><div><span class="mini-eyebrow">KOMOREBI · HANDCRAFT</span><h2 id="mini-title">${esc(o.menuName||getCraftProfile(o.profileId).name)}</h2></div><button class="mini-close" data-mini="close" aria-label="作業を中断して閉じる">×</button></header><div class="mini-mode">${esc(LABELS[o.mode]||LABELS.cook)}<span>お店の時計は一時停止</span></div><div class="mini-progress" aria-label="全${session.steps.length}工程の${session.index+1}工程目">${session.steps.map((step,i)=>`<span class="${i<session.index?'done':i===session.index?'current':''}" title="${esc(step.title)}"></span>`).join('')}</div>${o.mode==='demo'?'<p class="mini-demo-note">操作体験です。在庫・お金・熟練度は変わりません。</p>':''}${o.quantity>1?`<p class="mini-batch-note">代表1杯（1食）を操作し、今回の${o.quantity}杯（食）分の出来栄えに反映します。材料は全数量分を使用します。</p>`:''}<section class="mini-step-heading"><span class="mini-step-count">工程 ${session.index+1} / ${session.steps.length}</span><h3>${esc(s.title)}</h3><p>${esc(s.instruction)}</p></section>`;
  }
  function gauge(step, valueLabel='計量') {
    const max=step.max||100, low=clamp((step.target-step.tolerance)/max*100,0,100), width=step.tolerance*2/max*100;
    return `<div class="mini-meter-label"><span>${valueLabel}</span><strong data-mini-value>0 ${esc(step.unit||'')}</strong><span>目安 ${step.target}${esc(step.unit||'')}</span></div><div class="mini-meter" role="meter" aria-label="${esc(valueLabel)}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="0"><span class="mini-meter-zone" style="left:${low}%;width:${width}%"></span><span class="mini-meter-fill"></span><i class="mini-meter-needle"></i></div>`;
  }
  function stageBody(step) {
    const visual = `<div class="mini-scene">${sceneSvg(step)}</div>`;
    if(['measure','pressure'].includes(step.kind)) return `${visual}${gauge(step,step.kind==='pressure'?'押し加減':'いまの量')}<div class="mini-adjust"><button data-mini="nudge" data-value="-${step.smallStep||1}" aria-label="${step.smallStep||1}${esc(step.unit||'')}減らす">−</button><button class="mini-hold" data-mini="hold">${esc(step.action)}<small>押している間動きます</small></button><button data-mini="nudge" data-value="${step.smallStep||1}" aria-label="${step.smallStep||1}${esc(step.unit||'')}増やす">＋</button></div><p class="mini-input-hint">長押し / Space長押し。左右のボタンで少しずつ調整できます。</p><button class="mini-primary" data-mini="commit" disabled>この量で決める</button>`;
    if(step.kind==='dial')return `${visual}${gauge({...step,max:100},'粒度')}<label class="mini-range-label" for="mini-dial">グラインダーのダイヤル</label><input class="mini-range" id="mini-dial" data-mini-input="dial" aria-label="グラインダーの粒度" type="range" min="0" max="100" value="24" step="1"><div class="mini-range-ends"><span>${esc(step.leftLabel)}</span><span>${esc(step.rightLabel)}</span></div><button class="mini-primary" data-mini="commit">${esc(step.action)}</button>`;
    if(step.kind==='timing')return `${visual}${gauge({...step,max:100},'焼き色')}<button class="mini-primary" data-mini="timing">${esc(step.action)}</button><button class="mini-secondary" data-mini="commit" disabled>この焼き色で決める</button>`;
    if(step.kind==='steam')return `${visual}<div class="mini-steam-values"><div><span>ミルクの温度</span><strong data-mini-temp>5°C</strong></div><div><span>ノズル</span><strong data-mini-depth>浅い</strong></div></div>${gauge({...step,unit:'°C'},'温度')}<label class="mini-range-label" for="mini-depth">ノズルの深さ</label><input id="mini-depth" class="mini-range" data-mini-input="depth" aria-label="スチームノズルの深さ" type="range" min="0" max="100" step="1" value="20"><div class="mini-depth-buttons"><button class="mini-secondary" data-mini="depth" data-value="20">浅くして空気を入れる</button><button class="mini-secondary" data-mini="depth" data-value="68">深くして渦を作る</button></div><button class="mini-primary" data-mini="steam">スチーム開始</button><button class="mini-secondary" data-mini="commit" disabled>ノズルを清掃して仕上げる</button>`;
    if(step.kind==='align')return `<div class="mini-board mini-align-board" data-mini-board="align"><div class="mini-board-art">${sceneSvg(step)}</div><div class="mini-drop-target" style="left:${step.targetX}%;top:${step.targetY}%"><span>ここへ</span></div><button class="mini-piece" data-mini="piece" aria-label="${step.visual==='portafilter'?'ポルタフィルター':'商品'}を動かす。矢印キーでも操作できます" style="left:22%;top:76%">${step.visual==='portafilter'?'<span class="mini-filter-piece"></span>':'<span class="mini-food-piece"></span>'}</button></div><div class="mini-align-readout" data-mini-position>中心まで動かしましょう</div><div class="mini-arrow-controls" aria-label="位置の微調整"><button data-mini="move" data-x="-4" data-y="0" aria-label="左へ動かす">左</button><button data-mini="move" data-x="0" data-y="-4" aria-label="上へ動かす">上</button><button data-mini="move" data-x="0" data-y="4" aria-label="下へ動かす">下</button><button data-mini="move" data-x="4" data-y="0" aria-label="右へ動かす">右</button></div><button class="mini-primary" data-mini="commit" disabled>${esc(step.action)}</button>`;
    if(step.kind==='trace')return `<div class="mini-board mini-trace-board" data-mini-board="trace"><div class="mini-board-art">${sceneSvg(step)}</div><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" class="mini-trace-line"><polyline points="${stage.points.map(p=>p.join(',')).join(' ')}"/></svg>${stage.points.map(([x,y],i)=>`<button class="mini-trace-point ${i===0?'next':''}" data-mini="point" data-point="${i}" aria-label="${esc(step.traceLabel||'操作順')} ${i+1}" style="left:${x}%;top:${y}%">${i+1}</button>`).join('')}</div><p class="mini-task-progress" data-mini-progress>0 / ${stage.points.length} 点</p><p class="mini-input-hint">順番になぞる / 点をタップ / TabとEnterでも操作できます。</p><button class="mini-primary" data-mini="commit" disabled>${esc(step.action)}</button>`;
    if(step.kind==='sequence')return `${visual}<ol class="mini-recipe-order">${step.items.map((item,i)=>`<li data-recipe-index="${i}">${esc(item)}</li>`).join('')}</ol><p class="mini-task-progress" data-mini-progress>最初は「${esc(step.items[0])}」</p><div class="mini-ingredient-choices">${step.items.map((_,i)=>step.items.length-i-1).map(i=>`<button class="mini-secondary" data-mini="choice" data-choice="${i}">${esc(step.items[i])}</button>`).join('')}</div><button class="mini-primary" data-mini="commit" disabled>${esc(step.action)}</button>`;
    if(step.kind==='clean')return `<div class="mini-board mini-clean-board" data-mini-board="clean"><div class="mini-table-grain"></div>${STAIN_POINTS.map(([x,y],i)=>`<button class="mini-stain" data-mini="stain" data-stain="${i}" aria-label="汚れ ${i+1} を拭く" style="left:${x}%;top:${y}%;--angle:${i*37}deg"><span></span></button>`).join('')}<div class="mini-clean-cloth" aria-hidden="true">✧</div></div><p class="mini-task-progress" data-mini-progress>汚れ 6か所</p><button class="mini-primary" data-mini="commit" disabled>${esc(step.action)}</button>`;
    if(step.kind==='change') {
      const cash=checkoutAmounts(session.options.context);
      stage.cash=cash;
      return `<div class="mini-receipt"><span class="mini-eyebrow">KOMOREBI CAFÉ · RECEIPT</span><div><span>お会計</span><strong>${yen(cash.amount)}</strong></div><div><span>お預かり</span><strong>${yen(cash.tender)}</strong></div><div class="mini-change-due"><span>お釣り</span><strong>${yen(cash.change)}</strong></div></div><div class="mini-change-tray"><span>トレーにそろえた金額</span><strong data-mini-change>¥0</strong></div><div class="mini-coins">${[1000,500,100,50,10,5,1].map(n=>`<button data-mini="coin" data-value="${n}" aria-label="${n}円を追加" class="${n>=1000?'bill':''}">${n.toLocaleString('ja-JP')}<small>円</small></button>`).join('')}<button class="mini-clear-coins" data-mini="clear-coins">入れ直す</button></div><button class="mini-primary" data-mini="commit">${esc(step.action)}</button>`;
    }
    return visual;
  }
  function renderStage() {
    if(!session)return;
    createStage(); const s=session.steps[session.index];
    host.innerHTML=`<div class="mini-dialog" role="dialog" aria-modal="true" aria-labelledby="mini-title"><div class="mini-scroll">${header()}<div class="mini-stage" data-kind="${s.kind}">${stageBody(s)}</div><div class="mini-status" data-mini-status role="status" aria-live="polite"></div>${s.footnote?`<p class="mini-footnote">${esc(s.footnote)}</p>`:''}<details class="mini-assistance"><summary>操作の補助</summary><p>難しい操作は補助を使えます。この工程は60点で進みます。</p><button class="mini-secondary" data-mini="assist">補助してこの工程を進める · 60点</button></details><p class="mini-recipe-note">${esc(CRAFT_RECIPE_NOTE)}</p></div><div class="mini-paused" hidden><h3>作業を一時停止しています</h3><p>温度・タイミングは止まっています。</p><button class="mini-primary" data-mini="resume">作業に戻る</button></div></div>`;
    paint(); q('#mini-title')?.setAttribute('tabindex','-1');q('#mini-title')?.focus({preventScroll:true});
    if(session.paused)q('.mini-paused').hidden=false;
  }
  function paint() {
    if(!session||session.finished||!stage)return;
    const step=session.steps[session.index], v=step.kind==='steam'?stage.temp:stage.value;
    const max=step.max||100, percent=clamp(v/max*100,0,100);
    updateText('[data-mini-value]',`${rounded(v,step.precision||0)}${step.unit?' '+step.unit:''}`);
    const meter=q('.mini-meter');if(meter){meter.setAttribute('aria-valuenow',String(Math.round(v*10)/10));meter.style.setProperty('--value',`${percent}%`);}
    q('.mini-stage')?.style.setProperty('--progress',String(percent/100));
    const needle=q('[data-dial]');if(needle)needle.setAttribute('transform',`rotate(${stage.value*2.5-125} 180 150)`);
    const tamper=q('[data-tamper]');if(tamper)tamper.setAttribute('transform',`translate(0 ${stage.value/100*28})`);
    q('.mini-scene')?.classList.toggle('is-working',stage.active||stage.holding);
    const commit=q('[data-mini="commit"]');if(!commit)return;
    let ready=true;
    if(['measure','pressure'].includes(step.kind))ready=stage.value>0;
    if(step.kind==='timing')ready=stage.stopped;
    if(step.kind==='steam'){
      updateText('[data-mini-temp]',`${Math.round(stage.temp)}°C`);updateText('[data-mini-depth]',stage.depth<42?'浅い':'深い');
      updateText('[data-mini="steam"]',stage.active?'スチームを止める':stage.stopped?'スチーム停止済み':'スチーム開始');
      q('[data-mini="steam"]').disabled=stage.stopped||stage.busy;
      ready=stage.stopped;
    }
    if(step.kind==='timing'){
      updateText('[data-mini="timing"]',stage.active?step.stopAction:stage.stopped?'取り出しました':step.action);q('[data-mini="timing"]').disabled=stage.stopped||stage.busy;
    }
    if(step.kind==='align'){
      const piece=q('.mini-piece');if(piece){piece.style.left=`${stage.position.x}%`;piece.style.top=`${stage.position.y}%`;}
      const dist=Math.hypot(stage.position.x-step.targetX,stage.position.y-step.targetY);ready=dist<=13;
      updateText('[data-mini-position]',dist<=5?'きれいに位置が合いました':ready?'セットできます。微調整でさらに丁寧に。':'輪の中心へ動かしましょう');q('.mini-drop-target')?.classList.toggle('is-aligned',dist<=5);
    }
    if(step.kind==='trace'){
      ready=stage.progress>=stage.points.length;updateText('[data-mini-progress]',`${stage.progress} / ${stage.points.length} 点${ready?' · 手順が整いました':''}`);
      host.querySelectorAll('.mini-trace-point').forEach((el,i)=>{el.classList.toggle('done',i<stage.progress);el.classList.toggle('next',i===stage.progress);el.disabled=i<stage.progress;el.textContent=i<stage.progress?'✓':String(i+1);});
    }
    if(step.kind==='sequence'){
      ready=stage.choiceIndex>=step.items.length;updateText('[data-mini-progress]',ready?'順番どおりに重なりました':`次は「${step.items[stage.choiceIndex]}」`);
      host.querySelectorAll('[data-recipe-index]').forEach((el,i)=>el.classList.toggle('done',i<stage.choiceIndex));
      host.querySelectorAll('[data-choice]').forEach(el=>{el.disabled=Number(el.dataset.choice)<stage.choiceIndex;});
    }
    if(step.kind==='clean'){
      ready=stage.cleaned.size===STAIN_POINTS.length;updateText('[data-mini-progress]',ready?'すべてきれいになりました':`残り ${STAIN_POINTS.length-stage.cleaned.size}か所`);
      host.querySelectorAll('[data-stain]').forEach(el=>{const clean=stage.cleaned.has(Number(el.dataset.stain));el.classList.toggle('is-clean',clean);el.disabled=clean;});
    }
    if(step.kind==='change')updateText('[data-mini-change]',yen(stage.change));
    commit.disabled=!ready||stage.busy||session.paused;
  }
  function currentScore() {
    const s=session.steps[session.index];
    if(['measure','pressure','dial','timing'].includes(s.kind))return scoreTarget(stage.value,s.target,s.tolerance);
    if(s.kind==='steam')return Math.round(scoreTarget(stage.temp,s.target,s.tolerance)*.7+(stage.steamTime?stage.texture/stage.steamTime:0)*30);
    if(s.kind==='align')return scoreAlignment(stage.position.x,stage.position.y,s.targetX,s.targetY);
    if(s.kind==='change')return Math.max(40,100-stage.attempts*15);
    return Math.max(40,100-stage.errors*12);
  }
  async function commit(assisted=false) {
    if(!session||session.finished||session.paused||stage.busy)return;
    const step=session.steps[session.index];
    if(!assisted && q('[data-mini="commit"]')?.disabled)return;
    if(!assisted&&step.kind==='change'&&stage.change!==stage.cash.change){stage.attempts++;announce(stage.change>stage.cash.change?'お釣りが多くなっています。入れ直して確認しましょう。':'お釣りが足りません。金額を確認しましょう。');return;}
    stage.busy=true;stage.active=false;stage.holding=false;paint();q('.mini-close').disabled=true;
    const owner=session;
    const score=assisted?60:clamp(currentScore(),0,100);
    const entry={stepId:step.id,index:session.index,score,metrics:{value:Math.round(stage.value*100)/100,temperature:Math.round(stage.temp*10)/10,errors:stage.errors,attempts:stage.attempts,assisted}};
    try {
      const answer=await callback('onStep')?.(entry);
      if(session!==owner)return;
      if(answer?.ok===false){stage.busy=false;q('.mini-close').disabled=false;announce(answer.message||'この工程を確定できませんでした。');paint();return;}
      session.lastAnswer=answer||{};session.results.push(entry);session.index++;
      if(session.index>=session.steps.length)await finish();
      else renderStage();
    }catch(error){if(session!==owner)return;stage.busy=false;q('.mini-close').disabled=false;announce('作業結果を保存できませんでした。もう一度確定するか、中断してください。');paint();console.error('Mini-game stage failed',error);}
  }
  async function finish() {
    const owner=session;
    session.finished=true;
    const score=Math.round(session.results.reduce((n,r)=>n+r.score,0)/session.results.length);
    const payload={profileId:session.options.profileId,menuName:session.options.menuName,mode:session.options.mode,quantity:session.options.quantity,score,results:session.results.map(r=>({...r})),lastStep:session.lastAnswer};
    let answer;
    try{answer=await callback('onComplete')?.(payload);}catch(error){answer={ok:false,message:'作業結果を確定できませんでした。お店の状態を確認してください。'};console.error('Mini-game completion failed',error);}
    if(session!==owner)return;
    stage.busy=false;
    session.completed=answer?.ok!==false;session.payload=payload;
    const result={...(session.lastAnswer||{}),...(answer||{})}, grade=gradeScore(score), mode=session.options.mode;
    const note=!session.completed?(result.message||'作業は確定されていません。'):mode==='demo'?'操作体験が終わりました。在庫・お金・熟練度は変わっていません。':mode==='practice'?'今回の実技練習を記録しました。使った材料と閉店後の時間が反映されます。':mode==='service'?'接客作業を完了しました。':'作業台で完成品を受け取り、お客さまへお届けしましょう。';
    host.innerHTML=`<div class="mini-dialog mini-result" role="dialog" aria-modal="true" aria-labelledby="mini-result-title"><div class="mini-scroll"><span class="mini-eyebrow">KOMOREBI · ${mode==='demo'?'TRY THE CRAFT':'CRAFT RESULT'}</span><div class="mini-result-rank ${session.completed?'':'is-failed'}">${session.completed?grade.rank:'!'}</div><h2 id="mini-result-title" tabindex="-1">${session.completed?esc(grade.label):'作業を確定できませんでした'}</h2><p>${esc(session.options.menuName||getCraftProfile(session.options.profileId).name)}</p><div class="mini-result-score"><strong>${score}</strong><span>/ 100</span></div><p class="mini-result-note">${esc(note)}</p>${Number.isFinite(result.quality)?`<p class="mini-result-quality">今回の品質 <strong>${result.quality.toFixed(1)}</strong></p>`:''}${Number.isFinite(result.skillGain)?`<p class="mini-result-quality">熟練度 <strong>＋${result.skillGain.toFixed(2)}</strong></p>`:''}<ul class="mini-result-steps">${session.results.map((r,i)=>`<li><span>${esc(session.steps[i]?.title||r.stepId)}${r.metrics?.assisted?' <small>補助</small>':''}</span><strong>${r.score}<small>点</small></strong></li>`).join('')}</ul><button class="mini-primary" data-mini="close">${mode==='demo'?'メニューに戻る':'お店に戻る'}</button></div></div>`;
    q('#mini-result-title')?.focus({preventScroll:true});
  }
  function tick(time) {
    if(!session||destroyed)return;
    const dt=previousTime?clamp((time-previousTime)/1000,0,.08):0;previousTime=time;
    if(!session.finished&&!session.paused&&stage&&!stage.busy){
      const step=session.steps[session.index];stage.elapsed+=dt;
      if(stage.holding){stage.value=clamp(stage.value+(step.rate||10)*dt,0,step.max||100);stage.started=true;}
      if(stage.active&&step.kind==='timing'){stage.value=clamp(stage.value+step.speed*dt,0,100);if(stage.value>=100){stage.active=false;stage.stopped=true;}}
      if(stage.active&&step.kind==='steam'){
        const ideal=stage.temp<(step.airUntil||35)?(step.airDepth||20):(step.textureDepth||68);
        stage.texture+=dt*scoreTarget(stage.depth,ideal,18)/100;stage.steamTime+=dt;
        stage.temp=clamp(stage.temp+7.2*dt,5,80);if(stage.temp>=80){stage.active=false;stage.stopped=true;}
      }
      paint();
    }
    frame=requestAnimationFrame(tick);
  }
  function open(options={}) {
    if(destroyed)throw new Error('This mini-game UI was destroyed.');
    if(session)close({notify:false});
    lastFocus=document.activeElement;
    const profileId=options.profileId||'drip', steps=getCraftSteps(profileId), index=clamp(Number.isInteger(options.stepIndex)?options.stepIndex:0,0,steps.length-1);
    const results=Array.isArray(options.results)?options.results.slice(0,index).map((r,i)=>({stepId:steps[i].id,index:i,score:clamp(Number(r.score)||0,0,100),...(r.metrics?{metrics:{...r.metrics}}:{})})):[];
    session={options:{...options,profileId,mode:options.mode||'cook',quantity:Math.max(1,Math.floor(options.quantity||1))},steps,index,results,paused:false,finished:false,completed:false,payload:null};
    host.hidden=false;host.setAttribute('aria-hidden','false');previousTime=0;renderStage();frame=requestAnimationFrame(tick);
    return {profileId,stepIndex:index,totalSteps:steps.length};
  }
  function close({notify=true}={}) {
    if(!session)return;
    const previous=session, cb=callback('onClose');
    cancelAnimationFrame(frame);frame=0;previousTime=0;stage=null;session=null;host.hidden=true;host.setAttribute('aria-hidden','true');host.innerHTML='';
    if(lastFocus?.isConnected)lastFocus.focus({preventScroll:true});
    if(notify)cb?.({completed:previous.completed,score:previous.payload?.score,results:previous.results.map(r=>({...r})),mode:previous.options.mode});
  }
  function pause(){if(!session||session.finished)return;session.paused=true;if(stage){stage.holding=false;stage.pointerId=null;}const node=q('.mini-paused');if(node)node.hidden=false;paint();}
  function resume(){if(!session)return;session.paused=false;previousTime=performance.now();q('.mini-paused')?.setAttribute('hidden','');paint();}
  function release(){if(stage){stage.holding=false;stage.pointerId=null;}paint();}
  function visitPoint(index) {
    if(!stage||stage.busy)return;
    if(index===stage.progress){stage.progress++;announce(stage.progress===stage.points.length?'順番どおりにできました。':'');}
    else if(index>stage.progress){stage.errors++;announce(`${stage.progress+1}番の点から続けましょう。`);}
    paint();
  }
  function sampleBoard(event, board) {
    if(!stage||session?.paused||stage.busy)return;
    const p=pointOf(event,board), kind=board.dataset.miniBoard;
    if(kind==='align'){stage.position=p;paint();return;}
    if(kind==='trace'){const next=stage.points[stage.progress];if(next&&isTraceHit(p.x,p.y,next,10)){stage.progress++;paint();}}
    if(kind==='clean'){STAIN_POINTS.forEach((point,i)=>{if(isTraceHit(p.x,p.y,point,11))stage.cleaned.add(i);});const cloth=q('.mini-clean-cloth');if(cloth){cloth.style.left=`${p.x}%`;cloth.style.top=`${p.y}%`;}paint();}
  }
  function click(event) {
    const button=event.target.closest('[data-mini]');if(!button||button.disabled||!session)return;
    const action=button.dataset.mini;
    if(action==='close'){if(!stage?.busy)close();return;}
    if(action==='resume'){resume();return;}
    if(session.paused||session.finished||stage.busy)return;
    if(action==='commit'){void commit();return;}if(action==='assist'){void commit(true);return;}
    if(action==='nudge'){const step=session.steps[session.index];stage.value=clamp(stage.value+Number(button.dataset.value),0,step.max||100);stage.started=true;}
    if(action==='timing'||action==='steam'){if(stage.active){stage.active=false;stage.stopped=true;}else{stage.active=true;stage.started=true;}}
    if(action==='depth'){stage.depth=Number(button.dataset.value);q('#mini-depth').value=String(stage.depth);}
    if(action==='move'){stage.position={x:clamp(stage.position.x+Number(button.dataset.x),0,100),y:clamp(stage.position.y+Number(button.dataset.y),0,100)};}
    if(action==='point'){visitPoint(Number(button.dataset.point));return;}
    if(action==='choice'){
      const choice=Number(button.dataset.choice);
      if(choice===stage.choiceIndex){stage.choiceIndex++;announce('');}else{stage.errors++;announce('レシピの順番を確認しましょう。');}
    }
    if(action==='stain')stage.cleaned.add(Number(button.dataset.stain));
    if(action==='coin')stage.change=Math.min(100000,stage.change+Number(button.dataset.value));
    if(action==='clear-coins'){stage.change=0;announce('トレーを空にしました。');}
    paint();
  }
  function input(event){if(!stage||session?.paused||stage.busy)return;const kind=event.target.dataset.miniInput;if(kind==='dial')stage.value=clamp(Number(event.target.value)||0,0,100);if(kind==='depth')stage.depth=clamp(Number(event.target.value)||0,0,100);paint();}
  function pointerDown(event){
    if(!session||session.paused||session.finished||stage.busy)return;
    const button=event.target.closest('[data-mini]');
    if(button?.dataset.mini==='hold'){event.preventDefault();stage.holding=true;stage.started=true;stage.pointerId=event.pointerId;try{button.setPointerCapture(event.pointerId);}catch{}return;}
    const board=event.target.closest('[data-mini-board]');
    if(board){
      if(board.dataset.miniBoard==='align'&&button?.dataset.mini!=='piece')return;
      event.preventDefault();stage.pointerId=event.pointerId;try{board.setPointerCapture(event.pointerId);}catch{}sampleBoard(event,board);
    }
  }
  function pointerMove(event){if(!session||!stage||stage.pointerId!==event.pointerId)return;const board=q('[data-mini-board]');if(board){event.preventDefault();sampleBoard(event,board);}}
  function keydown(event){
    if(!session)return;
    if(event.key==='Escape'){event.preventDefault();if(!stage?.busy)close();return;}
    if(event.key==='Tab'){
      const focusable=[...host.querySelectorAll('button:not(:disabled),input,summary,[tabindex="0"]')].filter(el=>!el.closest('[hidden]')&&el.getClientRects().length>0);
      if(!focusable.length)return;const first=focusable[0],last=focusable.at(-1);
      if(event.shiftKey&&(document.activeElement===first||!host.contains(document.activeElement))){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }
    if(session.paused||session.finished||!stage||stage.busy)return;
    if(event.target.dataset?.mini==='hold'&&[' ','Enter'].includes(event.key)){event.preventDefault();stage.holding=true;stage.started=true;}
    if(event.target.dataset?.mini==='piece'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){
      event.preventDefault();const move={ArrowLeft:[-2,0],ArrowRight:[2,0],ArrowUp:[0,-2],ArrowDown:[0,2]}[event.key];stage.position.x=clamp(stage.position.x+move[0],0,100);stage.position.y=clamp(stage.position.y+move[1],0,100);paint();
    }
  }
  function keyup(event){if(event.target.dataset?.mini==='hold'&&[' ','Enter'].includes(event.key)){event.preventDefault();release();}}
  const listeners=[[host,'click',click],[host,'input',input],[host,'pointerdown',pointerDown],[host,'pointermove',pointerMove],[host,'pointerup',release],[host,'pointercancel',release],[host,'lostpointercapture',release],[host,'keydown',keydown],[host,'keyup',keyup],[window,'blur',pause],[document,'visibilitychange',()=>{if(document.hidden)pause();}]];
  listeners.forEach(([target,event,handler])=>target.addEventListener(event,handler));
  function destroy(){if(destroyed)return;close({notify:false});listeners.forEach(([target,event,handler])=>target.removeEventListener(event,handler));if(ownsHost)host.remove();destroyed=true;}
  return {open,close,destroy,isOpen:()=>!!session,pause,resume};
}
