/** Hands-on work recipes. Numeric targets are game recipes, not universal barista rules. */
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const step = (id, kind, title, instruction, options = {}) => ({ id, kind, title, instruction, ...options });
const dose = step('dose', 'measure', '豆を量る', 'ボタンを押している間、豆がホッパーに入ります。18 gを目安に指を離しましょう。', { visual: 'beans', target: 18, max: 26, tolerance: 1, rate: 5.5, unit: 'g', precision: 1, action: '豆を入れる', smallStep: 0.5 });
const grind = step('grind', 'dial', '豆を挽く', 'ダイヤルを緑の帯に合わせ、グラインダーで挽きます。抽出に合う粒度をそろえましょう。', { visual: 'grinder', target: 66, tolerance: 7, unit: '', action: 'この粒度で挽く', leftLabel: '粗い', rightLabel: '細かい' });
const tamp = step('tamp', 'pressure', '水平にタンピング', '粉をならし、水平に押し固めます。緑の帯で指を離して、押し加減をそろえましょう。', { visual: 'tamper', target: 70, max: 100, tolerance: 8, rate: 30, unit: '', precision: 0, action: 'タンパーを押す', smallStep: 5 });
const lock = step('lock', 'align', 'マシンにセット', 'ポルタフィルターをグループヘッドの輪へ動かしてから、ハンドルを回して固定します。', { visual: 'portafilter', action: '回して固定する', targetX: 50, targetY: 42 });
const extract = step('extract', 'measure', 'エスプレッソを抽出', '抽出を始め、カップの重さを見て止めます。このレシピは豆18 gに対して抽出量36 gが目安です。', { visual: 'espresso', target: 36, max: 52, tolerance: 2.5, rate: 9, unit: 'g', precision: 1, action: '抽出する', smallStep: 1, footnote: '抽出時間は操作用に短縮。実際の目安は豆・器具に合わせて調整します。' });
const milk = step('milk', 'measure', '冷たいミルクを量る', '冷たいミルクをピッチャーへ。泡立つ余裕を残し、150 mLを目安に量ります。', { visual: 'pitcher', target: 150, max: 220, tolerance: 10, rate: 42, unit: 'mL', precision: 0, action: 'ミルクを入れる', smallStep: 5 });
const steam = step('steam', 'steam', 'フォームミルクを作る', '最初はノズルを浅くして空気を含ませ、35°Cを過ぎたら深くして渦を作ります。60〜65°Cでスチームを止めましょう。', { visual: 'steam', target: 62, tolerance: 3, max: 80, airUntil: 35, airDepth: 20, textureDepth: 68, action: 'スチーム開始', footnote: '牛乳を使うゲーム内レシピです。終了時のノズル清掃・パージも工程に含めます。' });
const pour = step('pour', 'trace', 'ミルクを注いで仕上げる', '点を順番になぞって、細い流れから中央へ注ぎます。指を離しても続きから注げます。', { visual: 'latte', pattern: 'heart', action: '注ぎ終える', traceLabel: '注ぐ順番' });
const espresso = [dose, grind, tamp, lock, extract];
const plate = step('plate', 'align', 'お皿に盛りつける', 'できあがった商品をお皿の中央へ動かし、向きを整えて仕上げます。', { visual: 'plate', action: '盛りつけを決める', targetX: 50, targetY: 45 });
const heat = step('heat', 'timing', '焼き色を見て取り出す', '焼き色の目盛りが緑の帯に入ったら止めます。早すぎても、焼きすぎても仕上がりが変わります。', { visual: 'toast', target: 68, tolerance: 9, speed: 24, action: '焼き始める', stopAction: '取り出す', leftLabel: '薄い', rightLabel: '濃い' });
const assemble = step('assemble', 'sequence', '順番にはさむ', 'レシピの順番で材料を重ねましょう。選び間違えた材料は戻されます。', { visual: 'sandwich', items: ['下のパン', '具材', 'リーフ', '上のパン'], action: '組み立てを終える' });

const profiles = {
  latte: { name: 'カフェラテ', category: 'coffee', steps: [...espresso, milk, steam, pour] },
  espresso: { name: 'エスプレッソ', category: 'coffee', steps: espresso },
  americano: { name: 'アメリカーノ', category: 'coffee', steps: [...espresso, step('water', 'measure', 'お湯で濃さを整える', '抽出したエスプレッソにお湯を加え、全体の濃さを整えます。', { visual: 'espresso', target: 120, max: 180, tolerance: 10, rate: 34, unit: 'mL', precision: 0, action: 'お湯を加える', smallStep: 5 })] },
  iced_latte: { name: 'アイスラテ', category: 'coffee', steps: [...espresso, milk, step('ice', 'sequence', '冷たいグラスを組み立てる', '氷・冷たいミルク・エスプレッソの順に重ねます。熱いミルクは使いません。', { visual: 'iced', items: ['氷', '冷たいミルク', 'エスプレッソ'], action: 'グラスを仕上げる' })] },
  drip: { name: 'ハンドドリップ', category: 'coffee', steps: [dose, { ...grind, target: 43, instruction: 'ドリップに合う中挽きの帯へダイヤルを合わせ、豆を挽きます。' }, step('bloom', 'measure', '少量のお湯で蒸らす', '少量のお湯を含ませて、蒸らしのタイマーを30秒で止めます。表示時間は短縮して進みます。', { visual: 'drip', target: 30, max: 45, tolerance: 4, rate: 8, unit: '秒', precision: 0, action: '蒸らす', smallStep: 1 }), { ...pour, id: 'drip_pour', title: '円を描いて注ぐ', instruction: '中心から外へ、点を順番になぞってお湯を注ぎます。粉全体へ均等に広げましょう。', visual: 'drip', pattern: 'spiral' }] },
  matcha: { name: '抹茶ラテ', category: 'coffee', steps: [step('matcha_dose', 'measure', '抹茶を量る', '抹茶を3 g量り、器に入れます。', { visual: 'matcha', target: 3, max: 5, tolerance: 0.3, rate: 1, unit: 'g', precision: 1, action: '抹茶を入れる', smallStep: 0.1 }), step('whisk', 'trace', '抹茶を点てる', '少量のお湯を加え、点を順にジグザグになぞってダマをほぐします。', { visual: 'matcha', pattern: 'zigzag', action: '点て終える', traceLabel: '茶せんの順番' }), milk, steam, { ...pour, visual: 'matcha' }] },
  tea: { name: '紅茶', category: 'coffee', steps: [step('tea_dose', 'sequence', 'ティーバッグをセット', 'ポットにティーバッグ1袋を入れ、お湯を注ぐ準備をします。', { visual: 'tea', items: ['ポット', 'ティーバッグ1袋', 'お湯'], action: '蒸らしの準備を終える' }), step('steep', 'measure', '香りを引き出す', 'お湯を注ぎ、蒸らしタイマーを180秒で止めます。表示時間は短縮して進みます。', { visual: 'tea', target: 180, max: 260, tolerance: 15, rate: 45, unit: '秒', precision: 0, action: '蒸らす', smallStep: 5 }), { ...pour, id: 'tea_pour', title: 'カップに注ぐ', instruction: '点を順になぞり、ポットを傾けてカップへ静かに注ぎます。', visual: 'tea', pattern: 'spiral' }] },
  cocoa: { name: 'ココア', category: 'coffee', steps: [step('cocoa_dose', 'measure', 'ココアを量る', 'ココアを10 g量り、少量のミルクで練る準備をします。', { visual: 'cocoa', target: 10, max: 16, tolerance: 1, rate: 3, unit: 'g', precision: 1, action: 'ココアを入れる', smallStep: 0.5 }), step('mix', 'trace', 'なめらかに練る', 'ダマを残さないよう、点を順になぞって混ぜます。', { visual: 'cocoa', pattern: 'spiral', action: '混ぜ終える', traceLabel: '混ぜる順番' }), milk, steam] },
  milk: { name: 'ホットミルク', category: 'coffee', steps: [milk, steam, { ...pour, visual: 'pitcher' }] },
  toast: { name: 'トースト', category: 'kitchen', steps: [heat, step('spread', 'trace', '均等に塗り広げる', '点を順になぞり、端までバターやトッピングを塗り広げます。', { visual: 'toast', pattern: 'zigzag', action: '塗り終える', traceLabel: '塗る順番' }), plate] },
  french_toast: { name: 'フレンチトースト', category: 'kitchen', steps: [step('mixture', 'sequence', '卵液を作る', '卵、ミルクの順に合わせてからパンを浸します。', { visual: 'french', items: ['卵', 'ミルク', 'パン'], action: '卵液をなじませる' }), step('soak', 'trace', '両面になじませる', '点を順になぞり、パンへ卵液を均等に含ませます。', { visual: 'french', pattern: 'zigzag', action: '浸し終える' }), heat, { ...heat, id: 'flip', title: '裏面を焼く', action: '返して焼く', instruction: 'パンを返し、裏面も緑の帯の焼き色で取り出します。実際の調理時間は短縮しています。' }, plate] },
  sandwich: { name: 'サンドイッチ', category: 'kitchen', steps: [assemble, step('cut', 'trace', '形をそろえて切る', '切る線の点を順になぞり、具材を押しつぶさずに切り分けます。', { visual: 'sandwich', pattern: 'diagonal', action: '切り終える', traceLabel: '切る順番' }), plate] },
  cake: { name: 'ケーキ', category: 'kitchen', steps: [step('slice', 'align', 'ケーキをお皿へ', '仕入れたケーキを崩さないよう、お皿の中央へ運びます。', { ...plate, id: 'slice', title: 'ケーキをお皿へ', visual: 'cake', instruction: '仕入れたケーキを崩さないよう、お皿の中央へ運びます。' }), step('garnish', 'trace', '盛りつけを仕上げる', '点を順になぞり、きれいなラインになるようお皿を仕上げます。', { visual: 'cake', pattern: 'spiral', action: '仕上げる', traceLabel: '仕上げの順番' })] },
  salad: { name: 'サラダ', category: 'kitchen', steps: [step('salad_assemble', 'sequence', '彩りよく盛りつける', 'リーフを土台にして、具材と仕上げを順に重ねます。', { visual: 'salad', items: ['リーフ', '具材', '仕上げ'], action: '盛りつけを終える' }), { ...plate, visual: 'salad' }] },
  yogurt: { name: 'ヨーグルト', category: 'kitchen', steps: [step('yogurt_dose', 'measure', 'ヨーグルトを盛る', '器にヨーグルトを100 g量り入れます。', { visual: 'yogurt', target: 100, max: 150, tolerance: 8, rate: 28, unit: 'g', precision: 0, action: '器に入れる', smallStep: 5 }), step('fruit', 'sequence', 'トッピングを重ねる', 'ヨーグルトの上に果物、仕上げの順で重ねます。', { visual: 'yogurt', items: ['果物', '仕上げ'], action: '仕上げる' }), { ...plate, visual: 'yogurt' }] },
  clean: { name: 'テーブルの片づけ', category: 'service', steps: [step('wipe', 'clean', 'テーブルを拭く', '6か所の汚れを指で拭き取ります。汚れをタップしても拭けます。', { visual: 'table', action: '片づけを終える' })] },
  checkout: { name: 'お会計', category: 'service', steps: [step('change', 'change', 'お釣りをそろえる', 'お預かり額とお会計額を確認し、正しいお釣りをトレーにそろえましょう。', { visual: 'register', action: 'お釣りを渡す' })] },
};

profiles.cappuccino = { name: 'カプチーノ', category: 'coffee', steps: [...espresso, milk, { ...steam, airUntil: 40, instruction: '最初はノズルを浅くしてラテよりふんわり空気を含ませます。40°Cを過ぎたら深くして、60〜65°Cで止めます。' }, { ...pour, title: 'ふんわり注ぐ' }] };
profiles.flat_white = { name: 'フラットホワイト', category: 'coffee', steps: [...espresso, milk, { ...steam, airUntil: 28, instruction: 'はじめの空気の量は控えめに。28°Cを過ぎたらノズルを深くし、薄くきめ細かなフォームを60〜65°Cで仕上げます。' }, { ...pour, title: '薄いフォームで注ぐ' }] };
profiles.iced_coffee = { name: 'アイスコーヒー', category: 'coffee', steps: [...profiles.drip.steps, step('cool', 'sequence', '氷で冷やして仕上げる', 'グラスに氷を用意し、淹れたコーヒーを注いで冷やします。', { visual: 'iced', items: ['氷', 'コーヒー'], action: '冷たい一杯を仕上げる' })] };
profiles.milk_tea = { name: 'ミルクティー', category: 'coffee', steps: [...profiles.tea.steps, { ...milk, id: 'tea_milk', title: 'ミルクを加える', instruction: '濃いめに抽出した紅茶へミルクを量り加え、香りとコクを整えます。', target: 100, max: 150, tolerance: 8, rate: 30 }] };

const deepFreeze = value => { Object.freeze(value); for (const entry of Object.values(value)) if (entry && typeof entry === 'object' && !Object.isFrozen(entry)) deepFreeze(entry); return value; };
export const CRAFT_PROFILES = deepFreeze(profiles);
export function getCraftProfile(profileId = 'drip') { const key=String(profileId).replaceAll('-', '_'); return Object.hasOwn(CRAFT_PROFILES,key) ? CRAFT_PROFILES[key] : CRAFT_PROFILES.drip; }
export function getCraftSteps(profileId = 'drip') { return getCraftProfile(profileId).steps.map(s => ({ ...s, ...(s.items ? { items: [...s.items] } : {}) })); }
export function scoreTarget(value, target, tolerance = 1) {
  if (![value, target, tolerance].every(Number.isFinite) || tolerance <= 0) return 0;
  const error = Math.abs(value - target);
  return Math.round(clamp(100 - Math.max(0, error - tolerance * 0.35) / tolerance * 25, 0, 100));
}
export function scoreAlignment(x, y, targetX = 50, targetY = 45) {
  if (![x, y, targetX, targetY].every(Number.isFinite)) return 0;
  return scoreTarget(Math.hypot(x - targetX, y - targetY), 0, 4);
}
export function gradeScore(score) {
  const n = Number.isFinite(score) ? clamp(score, 0, 100) : 0;
  return n >= 90 ? { label: 'すばらしい仕上がり', rank: 'S' } : n >= 75 ? { label: '丁寧にできました', rank: 'A' } : n >= 55 ? { label: 'いい練習になりました', rank: 'B' } : { label: '次の一杯で磨こう', rank: 'C' };
}
export function tracePoints(pattern = 'heart') {
  const points = {
    heart: [[50,64],[37,51],[32,39],[39,31],[50,39],[61,31],[68,39],[63,51],[50,64]],
    spiral: [[50,48],[58,46],[60,55],[47,61],[36,51],[39,36],[59,30],[73,48],[66,68],[42,74],[25,58]],
    zigzag: [[24,30],[76,30],[24,42],[76,42],[24,54],[76,54],[24,66],[76,66]],
    diagonal: [[28,28],[38,38],[48,48],[58,58],[68,68]],
  };
  return (points[pattern] || points.heart).map(p => [...p]);
}
export function isTraceHit(x, y, point, radius = 11) { return [x,y,radius].every(Number.isFinite) && Array.isArray(point) && point.length === 2 && Math.hypot(x-point[0],y-point[1]) <= radius; }
export function checkoutAmounts(context = {}) {
  const amount = Number.isSafeInteger(context.amount) && context.amount >= 0 ? context.amount : 680;
  const tender = Number.isSafeInteger(context.tender) && context.tender >= amount ? context.tender : Math.ceil((amount + 1) / 1000) * 1000;
  return { amount, tender, change: tender - amount };
}
export const CRAFT_RECIPE_NOTE = '操作用に時間・動作を短縮したゲーム内レシピです。豆・器具・商品によって実際の適量や工程は変わります。';
