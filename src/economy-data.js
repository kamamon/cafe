/**
 * Shared economic assumptions and extensible recipe catalog for KOMOREBI v4.
 * Observations: 2026-12-03. All in-game amounts are tax-inclusive yen.
 * Source prices are examples, never a quote or an automatic loan approval.
 * `cost` is per usable recipe unit; `pack` is usable units per order pack.
 */
const freeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

export const RESEARCH_DATE = '2026-12-03';
export const SAVE_VERSION = 4;
export const OPEN_MINUTE = 9 * 60;
export const CLOSE_MINUTE = 18 * 60;
export const MINUTES_PER_SECOND = 0.6;
export const LOAN_INTEREST_RATE = 0.04; // Annual, never daily.
export const DEFAULT_OWNER_DRAW = 150000;
export const DAILY_EXPENSE = 0; // Legacy import only: actual costs accrue from the shop plan.
export const INITIAL_OPERATING_MODEL = freeze({
  date: '2027-01-01', awareness: 0.35, reputation: 3.8, skill: 25, recipeLevel: 45,
});

export const SOURCES = freeze([
  { id: 'jfc-startup-2026', title: '日本政策金融公庫 2026年度新規開業実態調査', url: 'https://www.jfc.go.jp/n/findings/pdf/kaigyo_261130_1.pdf', date: '2026-11-30', note: '全業種の公庫融資先。開業費用平均964万円・中央値558万円、資金調達平均1,183万円、自己資金277万円。カフェの平均ではない。' },
  { id: 'jfc-rate', title: '日本政策金融公庫 国民生活事業の金利', url: 'https://www.jfc.go.jp/n/rate/', date: '2026-12-01', note: '無担保・税務申告2期未了の基準年利3.65〜5.25%。ゲームは比較用に年4%固定。' },
  { id: 'jfc-loan', title: '日本政策金融公庫 新規開業・スタートアップ支援資金', url: 'https://www.jfc.go.jp/n/finance/search/01_sinkikaigyou_m.html', date: RESEARCH_DATE, note: '設備資金20年以内、運転資金10年以内。金利・審査は条件による。' },
  { id: 'jfc-food-guide', title: '日本政策金融公庫 創業の手引＋ 飲食版', url: 'https://www.jfc.go.jp/n/finance/sougyou/pdf/sougyou_tebiki_insyoku2406.pdf', date: '2024-06', note: '客単価×席数×回転数×営業日数で売上を検証。元金返済・生活費と経費を分ける。掲載業種別原価率は2019年調査。' },
  { id: 'jfc-cafe-example', title: '日本政策金融公庫 事業計画を数字にする', url: 'https://www.jfc.go.jp/n/finance/sougyou/column/202302/index.html', date: '2023-02', note: 'ドッグ・ガーデン・カフェの計画例。20坪・家賃月30万円、中古機器等と運転資金を積算。必要資金620万円・借入400万円は教材の設定で全国平均ではない。' },
  { id: 'wage-chiba', title: '千葉労働局 令和8年最低賃金', url: 'https://jsite.mhlw.go.jp/chiba-roudoukyoku/news_topics/_20261001_chingin_00004.html', date: '2026-10-01', note: '時間額1,195円。ゲームの千葉の募集時給は1,250円以上。' },
  { id: 'wage-tokyo', title: '東京労働局 令和8年最低賃金', url: 'https://jsite.mhlw.go.jp/tokyo-roudoukyoku/news_topics/houdou/20260901chinginka_00001.html', date: '2026-09-01', note: '2026-10-01から時間額1,280円。ゲームの東京の募集時給は1,350円以上。' },
  { id: 'rent-chiba', title: 'ランドハート 千葉の飲食可貸店舗募集', url: 'https://www.landheart-tenant.jp/restaurant/?publicbkn=1', date: RESEARCH_DATE, note: '例: 本千葉徒歩8分12坪、賃料85,800円＋共益費3,300円。稲毛徒歩5分15.22坪は242,000円＋10,000円。募集例であり地域平均ではない。一覧の税区分は不明。' },
  { id: 'rent-tokyo', title: 'アットホーム 東京主要エリア貸店舗募集動向 2026年度上期', url: 'https://www.athome.co.jp/corporate/wp-content/themes/news/pdf/kashitenpo-2026-firsthalf/kashitenpo-2026-firsthalf.pdf', date: '2026-11-04', note: '東京9エリアの飲食可募集賃料中央値31,166円/坪/月。税抜・共益費込、2026年4〜9月。税込換算約34,283円。' },
  { id: 'fitout', title: '店舗デザイン.COM カフェ等の施工実績集計', url: 'https://www.tenpodesign.com/cost/cafe', date: RESEARCH_DATE, note: '421件。スケルトン中央値60万円/坪、中心50%36.4〜85.0万円。居抜き改装中央値40万円/坪、中心50%23.3〜66.7万円。工事範囲・税区分は案件ごとに異なる。' },
  { id: 'espresso-new', title: 'おかってサローネ LA CIMBALI 新品機器', url: 'https://okatte-salone.com/?gid=2717703&mode=grp', date: RESEARCH_DATE, note: '税込本体価格例: M26-DT/1B 808,000円、M26-DT/2(TS) 1,848,000円、MOD-2ミル388,000円。搬入・設置工事は別。' },
  { id: 'espresso-used', title: 'テンポス 中古コーヒー機器', url: 'https://www.tenpos.com/c/outlet-heat-machine/outlet-coffee-machine', date: RESEARCH_DATE, note: '税込中古個体例: M21JU-DT 356,400円、MOD-2ミル165,000円、ドリップミル66,000円。在庫・状態は個体ごとに異なる。' },
  { id: 'kalita-et350', title: 'Kalita ET-350 商品情報', url: 'https://www.kalita.co.jp/products/electricmill/2074', date: RESEARCH_DATE, note: '業務用ドリップ抽出機。税込88,000円を参照。メーカー価格と中古販売価格を混同しない。' },
  { id: 'kalita-highcut', title: 'Kalita ハイカットミル 商品情報', url: 'https://www.kalita.co.jp/products/set/2046', date: RESEARCH_DATE, note: '税込159,500円を参照。' },
  { id: 'ek43', title: 'メリタジャパン MAHLKÖNIG 2026年価格改定', url: 'https://melitta-partners.jp/client_info/MELITTA_C/infoimage/202601grinderinfomation.pdf', date: '2026-01', note: 'EK43の税込715,000円を参照。' },
  { id: 'fridge-new', title: 'テンポス ホシザキ RT-120SNG-1', url: 'https://www.tenpos.com/c/brand/hoshizaki/hoshizaki-coldtable/dm3-rt-120sng-1', date: RESEARCH_DATE, note: '税込本体193,960円、公称243Lのコールドテーブル。' },
  { id: 'fridge-used', title: 'テンポス 中古コールドテーブル', url: 'https://www.tenpos.com/c/area-all/area-kanto/kanagawa/kawasaki/2500010246460', date: RESEARCH_DATE, note: '税込145,860円の中古243L冷蔵庫個体例。' },
  { id: 'freezer', title: 'テンポス 業務用前扉冷凍ストッカー119L', url: 'https://www.tenpos.com/c/TB/TB-fridge/md1-tbuf-119-rh', date: RESEARCH_DATE, note: '税込34,970円。上位282Lの46,420円は同系列販売価格の参考値。' },
  { id: 'ice', title: 'テンポス ホシザキ25kg製氷機', url: 'https://www.tenpos.com/c/special-contents1/special-chinese/kitchen/icemachine/dm3-im-25m-2', date: RESEARCH_DATE, note: '税込164,885円。製氷量は貯氷量とは異なる。' },
  { id: 'dishwasher', title: 'テンポス ホシザキ JWE-400TUC3 食器洗浄機', url: 'https://www.tenpos.com/c/storage20/dish-washer1/aa1-2889050', date: RESEARCH_DATE, note: '税込671,957円。給排水・電気工事は建築工事側。' },
  { id: 'oven', title: 'テンポス 業務用コンベクションオーブン', url: 'https://www.tenpos.com/c/bread-slicer-all/baked-goods/cake-oven-all/cake-oven-2', date: RESEARCH_DATE, note: '税込本体例: MCOE-064B 281,578円、MCOE-087B 387,446円。' },
  { id: 'sink', title: 'テンポス 二槽シンク', url: 'https://www.tenpos.com/c/equipment-all/equipment-stand21/sink-2', date: RESEARCH_DATE, note: '二槽シンクHTB2S-094本体40,910円、奥行違い45,090円の税込例。専用手洗い器を含む価格ではない。給排水工事等は別。' },
  { id: 'furniture', title: 'テンポス カフェ用テーブル・椅子', url: 'https://www.tenpos.com/c/table1/cafe-coffee', date: RESEARCH_DATE, note: '500mm角テーブル24,860円＋椅子2脚23,760円（税込）のセット構成を積算。4席卓は2台を合わせる想定。収納等60,000円は推定。' },
  { id: 'beans-ucc', title: 'UCC公式オンラインストア 業務用コーヒー豆', url: 'https://store.ucc.co.jp/category/ITEM_270/', date: RESEARCH_DATE, note: 'グランゼ マイルド500g税込3,142円。18g×27杯の使用量に換算しゲーム単価116円、27杯パック3,132円へ丸め。送料は別。' },
  { id: 'milk-ff', title: 'UCCフーヅフリッジ 北海道牛乳', url: 'https://foodsfridge.jp/collections/all?page=25', date: RESEARCH_DATE, note: 'お店のための北海道牛乳1,000mL税込475円の掲載例。150mL×6杯＋フォーム等の余裕を見てゲームは79円×6杯。' },
  { id: 'menu-doutor', title: 'ドトール 2026年7月の価格改定', url: 'https://www.doutor.co.jp/news/newsrelease/detail/20260701110453.html', date: '2026-07-01', note: '7月23日改定の税込例: Sブレンド300円、Sラテ400円、ミラノサンドA520円。チェーンの販売価格で、個店の適正価格を保証しない。' },
  { id: 'menu-bluebottle', title: 'Blue Bottle Coffee Holiday Collection 2026', url: 'https://store.bluebottlecoffee.jp/pages/holidaycollection2026', date: RESEARCH_DATE, note: '季節メニューの税込例: ドリップ630円・750円、クレームブリュレラテ1,280円。通常商品や全国平均とは区別。' },
  { id: 'sca-skills', title: 'SCA Coffee Skills Program', url: 'https://education.sca.coffee/coffee-skills-program', date: RESEARCH_DATE, note: '抽出・ミルクの質感・作業順序・レシピ開発・感覚評価を学ぶ技能体系。基礎7時間・中級14時間・上級21時間等。ゲームの成長率や練習時間は独自モデル。' },
  { id: 'ucc-storage', title: 'UCC 開封後のレギュラーコーヒー', url: 'https://www.ucc.co.jp/customer/faq/faq007.html', date: RESEARCH_DATE, note: '味・香りの目安は豆なら約1か月、粉なら7〜10日。ゲームの豆30日は風味劣化の管理基準。' },
  { id: 'meiji-storage', title: '明治 牛乳をおいしく飲もう', url: 'https://www.meiji.co.jp/meiji-shokuiku/know/lovable-milk/milk/drink/', date: RESEARCH_DATE, note: '冷蔵10℃以下・開封後は2日を目安。ゲームは未開封/開封を一つの納品ロットに簡略化し、納品後3日の運用期限とする。' },
  { id: 'milk-delivery', title: '武田牛乳店 法人向け定期配送', url: 'https://tkd-milk.com/contents/category/business/', date: RESEARCH_DATE, note: '実例は翌週分をまとめて注文し、毎日・週2回等で分納、月単位の請求。月1回契約へまとめるゲーム設計は応用で、一般的な発注慣行という意味ではない。' },
  { id: 'meta-auction', title: 'Meta 広告オークションと配信の説明', url: 'https://about.fb.com/wp-content/uploads/2023/01/Toward_fairness_in_personalized_ads.pdf', date: '2023-01', note: '広告配信は入札、推定アクション率、広告の品質等で決まる。ゲームの広告費→認知→来店の係数は独自モデルで、実際のCPM/CACの推定ではない。' },
  { id: 'emergency-delivery', title: 'SBS即配便 飲食店の食材配送事例', url: 'https://www.sbs-sokuhai.com/sbsskhi/solution/case006_foodstuffs/', date: RESEARCH_DATE, note: 'チルド食材の当日配達等の事例。ゲームの緊急割増15%・送料1,500円・2時間は公表運賃ではなくモデル設定。' },
  { id: 'tea-ff', title: 'UCCフーヅフリッジ テトラアールグレイ50TB', url: 'https://foodsfridge.jp/products/418421000', date: '2026-12-04', note: '税込1,393円、2g×50袋。ゲームは1袋28円、1箱1,400円へ丸め。150mL・2分の抽出例はこの商品の案内で、すべての茶葉に共通ではない。' },
  { id: 'cocoa-tomiz', title: '富澤商店 純ココアパウダー', url: 'https://tomiz.com/category/351505', date: '2026-12-04', note: '純ココアパウダー500gの通常掲載価格2,937円（税込）。セール価格と区別し、ゲームは10g59円×50食=2,950円へ丸め。' },
]);

export const MODEL_NOTES = freeze([
  '調査基準日は2026年12月3日。実売例・メーカー価格・公表統計と、ゲーム用推定を区別しています。',
  'すべて税込の簡易管理会計です。消費税申告・所得税・税法上の減価償却・実際の融資審査は再現していません。',
  '内装は建築・給排水・電気・換気・空調・固定カウンター・専用手洗い器等の推定見積。可動式の厨房機器本体と家具を除き、別項目で積算しています。',
  '賃料は実際の募集例を参考にした3商圏の比較シナリオです。面積、階数、築年、契約条件で変わり、特定の物件を契約する価格ではありません。',
  '保証金は預け資産。礼金・仲介等とは分けます。退去時の原状回復や保証金償却はこのゲームの対象外です。',
  '来客・価格受容・SNS効果・熟練成長・故障予備費・食品の運用期限・採用費・付帯人件費はゲーム用の推定です。実店舗の平均や売上保証ではありません。',
  '月1回の通常発注で月間数量を契約・前払し、生鮮品は分納します。納品前の食材は使えません。緊急便は15%割増＋1,500円、約2営業時間のモデルです。',
  '食品期限は安全を保証する期限ではなく、納品・開封をまとめたゲーム上の運用基準です。実際は商品表示と保存条件を確認します。',
  '食材価格のうち豆・牛乳・紅茶・ココアは掲載価格から換算、その他は仕入れシナリオの推定値です。端数・使用可能量への換算で掲載価格と数円〜十数円の差があります。追加メニュー資料は2026年12月4日確認です。',
  'メニューは材料・作業工程・販売条件のデータで追加できます。定番24品に加え、開発済み商品の看板商品と2〜3品のセットを作成できます。新商品も材料原価・保管・納品の制約を受けます。',
  '給与は働いた時間に応じて発生し月末支払。12%の付帯負担は福利・保険・教育等の概算で、すべてのアルバイトに同率の法定保険料がかかるという意味ではありません。',
]);

const location = (id, name, description, rentPerTsubo, depositMonths, dailyDemand, priceFactor, wages, weekdayFactors, sourceIds) => ({
  id, name, description, rentPerTsubo, depositMonths,
  dailyDemand, baseDailyCustomers: dailyDemand, priceFactor, priceTolerance: priceFactor,
  wage: wages.hall, hourlyWage: wages, weekdayFactors, sourceIds,
  assumption: '賃料は募集実例を参考にした税込モデル。需要・価格許容・曜日係数は比較シナリオで、来店を保証しません。',
});
export const LOCATIONS = freeze({
  residential: location('residential', '千葉・住宅街', '家賃を抑え、近隣の常連を育てる。平日は落ち着き、週末は家族の来店が増えます。', 10000, 3, 42, 0.97, { hall: 1250, kitchen: 1300 }, [1.18, 0.84, 0.88, 0.92, 0.96, 1.04, 1.18], ['rent-chiba', 'wage-chiba']),
  station: location('station', '千葉・駅前', '通勤や買い物の人が行き交う。昼と夕方の集中に対応できる体制が必要です。', 17000, 6, 66, 1.05, { hall: 1250, kitchen: 1350 }, [0.92, 1.00, 1.00, 1.02, 1.02, 1.10, 1.06], ['rent-chiba', 'wage-chiba']),
  city: location('city', '東京・商業地', '通行量と価格許容は高め。賃料・時給と競争も大きく、認知だけで利益は出ません。', 34000, 8, 90, 1.18, { hall: 1350, kitchen: 1450 }, [1.00, 0.94, 0.98, 1.00, 1.04, 1.10, 1.15], ['rent-tokyo', 'wage-tokyo']),
});

const size = (id, name, tsubo, seats, tableIds, maxStaff, monthlyUtilities, monthlyOther, initialStockMultiplier) => ({
  id, name, tsubo, areaTsubo: tsubo, areaM2: Math.round(tsubo * 3.305785 * 10) / 10,
  seats, tableIds, maxStaff, monthlyUtilities, monthlyOther, initialStockMultiplier,
  furnitureCost: (seats / 2) * (24860 + 23760) + 60000,
  description: `${tsubo}坪・${seats}席。厨房・収納・通路を含む。`,
  assumption: '席密度・光熱費・雑費は店舗運営用のモデル推定。家具は販売例を積算。',
});
export const SHOP_SIZES = freeze({
  small: size('small', '小さなお店', 10, 8, [1, 3], 2, 40000, 18000, 1),
  medium: size('medium', '街角のお店', 15, 16, [1, 2, 3, 4], 3, 60000, 24000, 1.5),
  large: size('large', '広々としたお店', 20, 24, [1, 2, 3, 4, 5, 6], 4, 80000, 30000, 2),
});

export const PROPERTY_TYPES = freeze({
  fitted: { id: 'fitted', name: '居抜き改装', fitoutPerTsubo: 280000, description: '既存の配管・換気・内装を使える物件を部分改装。機器本体・家具は別途購入。', sourceIds: ['fitout'], assumption: '工事のみ28万円/坪の推定。必要設備を再利用できる場合に限定したモデル。' },
  shell: { id: 'shell', name: 'スケルトン', fitoutPerTsubo: 450000, description: '空の区画から給排水・電気・換気・空調・カウンター等を新設。機器本体・家具は別途購入。', sourceIds: ['fitout'], assumption: '工事のみ45万円/坪の推定。可動式機器・家具の価格を別計上し、実績集計の総額とは区別。' },
});

const item = (name, price, sourceIds = [], note = '税込本体の参照価格。設置工事別。') => ({ name, price, sourceIds, note });
const tier = (id, name, items, qualityBonus, speedFactor, capacity, maintenanceMonthly, extra = {}) => ({
  id, name, price: items.reduce((sum, entry) => sum + entry.price, 0), items,
  qualityBonus, speedFactor, capacity, maintenanceMonthly,
  sourceIds: [...new Set(items.flatMap((entry) => entry.sourceIds))],
  assumption: '本体価格の参照例を積算。品質・速度・実用容量・保守予備費はゲーム推定。',
  ...extra,
});
export const EQUIPMENT_CATALOG = freeze({
  coffee: {
    basic: tier('basic', '中古で開業', [item('中古M21JU-DT エスプレッソ機', 356400, ['espresso-used']), item('中古MOD-2 専用ミル', 165000, ['espresso-used']), item('中古ドリップミル', 66000, ['espresso-used']), item('Kalita ET-350', 88000, ['kalita-et350'])], 0, 1.12, 36, 6000, { servingsPerHour: 36 }),
    standard: tier('standard', '新品の1グループ機', [item('M26-DT/1B', 808000, ['espresso-new']), item('MOD-2 専用ミル', 388000, ['espresso-new']), item('Kalita ハイカットミル', 159500, ['kalita-highcut']), item('Kalita ET-350', 88000, ['kalita-et350'])], 3, 0.95, 48, 4500, { servingsPerHour: 48 }),
    premium: tier('premium', '2グループ機と上位ミル', [item('M26-DT/2(TS)', 1848000, ['espresso-new']), item('MOD-2 専用ミル', 388000, ['espresso-new']), item('MAHLKÖNIG EK43', 715000, ['ek43']), item('Kalita ET-350', 88000, ['kalita-et350'])], 5, 0.78, 72, 7000, { servingsPerHour: 72 }),
  },
  kitchen: {
    basic: tier('basic', '小型オーブンと基本道具', [item('小型業務用オーブン', 100000, [], '参照相場を用いたモデル見積。特定商品の実売価格ではありません。'), item('作業台・調理道具・浄水・POS等', 180000, [], '備品一式のモデル見積。内装工事・家具とは別。')], 0, 1.08, 24, 2500, { servingsPerHour: 24 }),
    standard: tier('standard', '業務用コンベクション', [item('MCOE-064B', 281578, ['oven']), item('作業台・調理道具・浄水・POS等', 200000, [], '備品一式のモデル見積。')], 2, 0.9, 36, 3000, { servingsPerHour: 36 }),
    premium: tier('premium', '大型コンベクション', [item('MCOE-087B', 387446, ['oven']), item('作業台・調理道具・浄水・POS等', 300000, [], '備品一式のモデル見積。')], 4, 0.76, 48, 4500, { servingsPerHour: 48 }),
  },
  refrigeration: {
    basic: tier('basic', '中古冷蔵・小型冷凍', [item('中古コールドテーブル243L', 145860, ['fridge-used']), item('前扉冷凍ストッカー119L', 34970, ['freezer']), item('25kg製氷機', 164885, ['ice'])], 0, 1, 180, 2500, { storageCapacity: { dry: 120, cold: 180, frozen: 90 }, nominalColdLiters: 243, nominalFrozenLiters: 119 }),
    standard: tier('standard', '新品コールドテーブル', [item('RT-120SNG-1 243L', 193960, ['fridge-new']), item('前扉冷凍ストッカー119L', 34970, ['freezer']), item('25kg製氷機', 164885, ['ice'])], 1, 1, 210, 2000, { storageCapacity: { dry: 180, cold: 210, frozen: 100 }, nominalColdLiters: 243, nominalFrozenLiters: 119 }),
    premium: tier('premium', '冷蔵2台と大型冷凍', [item('RT-120SNG-1 243L ×2台', 387920, ['fridge-new']), item('チェストフリーザー282L', 46420, ['freezer'], '同系列の上位サイズ参考価格。'), item('上位製氷機', 200000, [], '製氷機価格例を参考にしたモデル見積。')], 1, 1, 420, 3500, { storageCapacity: { dry: 260, cold: 420, frozen: 240 }, nominalColdLiters: 486, nominalFrozenLiters: 282 }),
  },
  washing: {
    basic: tier('basic', '二槽シンクで食器を手洗い', [item('二槽シンク HTB2S-094', 40910, ['sink'])], 0, 1.2, 18, 500),
    standard: tier('standard', 'シンクと食器洗浄機', [item('二槽シンク HTB2S-094', 40910, ['sink']), item('JWE-400TUC3', 671957, ['dishwasher'])], 0, 0.72, 40, 3000),
    premium: tier('premium', '広いシンクと食器洗浄機', [item('奥行の広い二槽シンク', 45090, ['sink']), item('JWE-400TUC3', 671957, ['dishwasher'])], 0, 0.64, 48, 3200),
  },
});

export const STAFF_ROLES = freeze({
  hall: { id: 'hall', name: 'ホール', hiringFee: 25000, dailyWage: 5000, hourlyWage: { residential: 1250, station: 1250, city: 1350 }, burdenRate: 0.12, defaultHours: 4, hoursOptions: [4, 6, 8], maxPerRole: 2, description: '勤務中に注文・会計・片づけを担当。人数と時間に応じた賃金が発生。', assumption: '採用費25,000円と付帯負担12%はゲーム用の概算。' },
  kitchen: { id: 'kitchen', name: 'キッチン', hiringFee: 35000, dailyWage: 5200, hourlyWage: { residential: 1300, station: 1350, city: 1450 }, burdenRate: 0.12, defaultHours: 4, hoursOptions: [4, 6, 8], maxPerRole: 2, description: '勤務中に調理工程を補助。技能・設備・混雑によって提供速度が変化。', assumption: '採用費35,000円と付帯負担12%はゲーム用の概算。' },
});

export const INGREDIENTS = freeze({
  beans: { name: 'コーヒー豆', unit: '杯分', cost: 116, pack: 27, packageLabel: '500g袋 / 18g×27杯', shelfLifeDays: 30, deliveryEveryDays: 30, storage: 'dry', volume: 0.045, sourceIds: ['beans-ucc', 'ucc-storage'], assumption: '使用可能量へ換算し丸め。開封後の風味保持を30日で表現。' },
  milk: { name: 'ミルク', unit: '杯分', cost: 79, pack: 6, packageLabel: '1L / 150mL×6杯＋泡立て余裕', shelfLifeDays: 3, deliveryEveryDays: 2, storage: 'cold', volume: 1 / 6, sourceIds: ['milk-ff', 'meiji-storage'], assumption: '納品後3日の運用期限はモデル。現実の開封後は商品表示・保存状態を確認。' },
  matcha: { name: '抹茶', unit: '杯分', cost: 60, pack: 33, packageLabel: '100g / 3g×33杯', shelfLifeDays: 30, deliveryEveryDays: 30, storage: 'dry', volume: 0.01, sourceIds: [], assumption: '100g約1,980円の仕入シナリオ推定。現物の実売価格ではない。' },
  bread: { name: '食パン', unit: '枚', cost: 50, pack: 6, packageLabel: '6枚切り1斤', shelfLifeDays: 3, deliveryEveryDays: 2, storage: 'dry', volume: 0.18, sourceIds: [], assumption: '1斤300円の仕入シナリオ推定。ゲームでは常温3日で廃棄。' },
  butter: { name: 'バター', unit: '食分', cost: 30, pack: 45, packageLabel: '450g / 10g×45食', shelfLifeDays: 30, deliveryEveryDays: 15, storage: 'cold', volume: 0.015, sourceIds: [], assumption: '450g1,350円の仕入シナリオ推定。' },
  eggs: { name: 'たまご', unit: '個', cost: 35, pack: 10, packageLabel: '10個パック', shelfLifeDays: 14, deliveryEveryDays: 7, storage: 'cold', volume: 0.08, sourceIds: [], assumption: '10個350円の仕入シナリオ推定。期限14日はモデル。' },
  greens: { name: 'リーフ', unit: '食分', cost: 45, pack: 10, packageLabel: '300g / 30g×10食', shelfLifeDays: 3, deliveryEveryDays: 2, storage: 'cold', volume: 0.15, sourceIds: [], assumption: '300g450円の仕入シナリオ推定。容積には葉物のかさを含む。' },
  cake: { name: 'チーズケーキ', unit: '切', cost: 250, pack: 6, packageLabel: '冷凍6カット', shelfLifeDays: 30, deliveryEveryDays: 15, storage: 'frozen', volume: 0.2, sourceIds: [], assumption: '仕入冷凍ケーキ6切1,500円のモデル。開発は盛り付け・提供レシピの改良。' },
  tea: { name: '紅茶', unit: '袋', cost: 28, pack: 50, packageLabel: '2g×50ティーバッグ', shelfLifeDays: 90, deliveryEveryDays: 30, storage: 'dry', volume: 0.005, sourceIds: ['tea-ff'], assumption: '掲載1,393円/50袋から丸め。90日は開封後の風味管理を簡略化した運用期限。' },
  cocoa: { name: 'ココア', unit: '食分', cost: 59, pack: 50, packageLabel: '500g / 10g×50食', shelfLifeDays: 60, deliveryEveryDays: 30, storage: 'dry', volume: 0.02, sourceIds: ['cocoa-tomiz'], assumption: '通常掲載2,937円/500gから丸め。60日はゲーム用の開封後運用期限。' },
  jam: { name: 'いちごジャム', unit: '食分', cost: 40, pack: 25, packageLabel: '500g / 20g×25食', shelfLifeDays: 14, deliveryEveryDays: 7, storage: 'cold', volume: 0.03, sourceIds: [], assumption: '500g1,000円の仕入れシナリオ。開封後14日で管理するゲーム用推定。' },
  cheese: { name: 'チーズ', unit: '食分', cost: 40, pack: 50, packageLabel: '1kg / 20g×50食', shelfLifeDays: 7, deliveryEveryDays: 5, storage: 'cold', volume: 0.03, sourceIds: [], assumption: '1kg2,000円の仕入れシナリオ。個別商品の実売額・安全期限ではない。' },
  ham: { name: 'スライスハム', unit: '食分', cost: 90, pack: 16, packageLabel: '約500g / 30g×16食', shelfLifeDays: 3, deliveryEveryDays: 2, storage: 'cold', volume: 0.04, sourceIds: [], assumption: '可食480gを1,440円とする仕入れシナリオ。開封をまとめて3日管理するモデル。' },
  yogurt: { name: 'プレーンヨーグルト', unit: '食分', cost: 60, pack: 10, packageLabel: '1kg / 100g×10食', shelfLifeDays: 5, deliveryEveryDays: 3, storage: 'cold', volume: 0.12, sourceIds: [], assumption: '1kg600円の仕入れシナリオ。5日は開封後管理を簡略化したゲームの運用期限。' },
  berries: { name: '冷凍ベリー', unit: '食分', cost: 90, pack: 10, packageLabel: '500g / 50g×10食', shelfLifeDays: 30, deliveryEveryDays: 15, storage: 'frozen', volume: 0.08, sourceIds: [], assumption: '500g900円の仕入れシナリオ。冷凍保管30日と調理時の解凍をまとめて扱う。' },
});

const menu = (entry) => ({ type: 'single', initiallyUnlocked: false, ...entry, price: entry.basePrice, sourceIds: ['menu-doutor', 'menu-bluebottle', 'sca-skills'], assumption: '販売価格・開発費・調理時間はゲーム用の設定。材料費はレシピ×食材単価で算出。' });
export const MENU = freeze([
  menu({ id: 'coffee', name: 'ハンドドリップ', basePrice: 580, station: 'coffee', category: 'coffee', craftProfile: 'drip', duration: 6, recipe: { beans: 1 }, description: '豆18gで淹れる定番の一杯。', color: '#8c5839', icon: 'coffee', initiallyUnlocked: true, developmentCost: 3000 }),
  menu({ id: 'latte', name: 'カフェラテ', basePrice: 680, station: 'coffee', category: 'coffee', craftProfile: 'latte', duration: 8, recipe: { beans: 1, milk: 1 }, description: 'エスプレッソときめ細かなミルク。', color: '#d8b88b', icon: 'cup', initiallyUnlocked: true, developmentCost: 4500 }),
  menu({ id: 'matcha', name: '抹茶ラテ', basePrice: 720, station: 'coffee', category: 'coffee', craftProfile: 'matcha', duration: 7, recipe: { matcha: 1, milk: 1 }, description: '抹茶の苦みとミルクの甘みを調整。', color: '#82a26f', icon: 'leaf', initiallyUnlocked: false, developmentCost: 6500 }),
  menu({ id: 'toast', name: 'バタートースト', basePrice: 520, station: 'kitchen', category: 'kitchen', craftProfile: 'toast', duration: 7, recipe: { bread: 1, butter: 1 }, description: '焼き加減とバターの広がりが決め手。', color: '#d7a15e', icon: 'toast', initiallyUnlocked: true, developmentCost: 3000 }),
  menu({ id: 'sandwich', name: 'たまごサンド', basePrice: 850, station: 'kitchen', category: 'kitchen', craftProfile: 'sandwich', duration: 10, recipe: { bread: 2, eggs: 1, greens: 1 }, description: 'たまごとリーフをはさんだ軽いランチ。', color: '#e2bc55', icon: 'sandwich', initiallyUnlocked: true, developmentCost: 5000 }),
  menu({ id: 'cake', name: 'チーズケーキ', basePrice: 650, station: 'kitchen', category: 'kitchen', craftProfile: 'cake', duration: 4, recipe: { cake: 1 }, description: '仕入れた冷凍ケーキの仕上げと提供を研究。', color: '#e6c887', icon: 'cake', initiallyUnlocked: false, developmentCost: 6000 }),
  menu({ id: 'espresso', name: 'エスプレッソ', basePrice: 520, station: 'coffee', category: 'coffee', craftProfile: 'espresso', duration: 6, recipe: { beans: 1 }, description: '挽き目、タンピング、抽出量を合わせる濃い一杯。', color: '#70442f', icon: 'coffee', developmentCost: 3500 }),
  menu({ id: 'americano', name: 'アメリカーノ', basePrice: 580, station: 'coffee', category: 'coffee', craftProfile: 'americano', duration: 7, recipe: { beans: 1 }, description: 'エスプレッソを湯で整え、香りを軽やかに。', color: '#8a5838', icon: 'coffee', developmentCost: 3500 }),
  menu({ id: 'iced_coffee', name: 'アイスドリップ', basePrice: 620, station: 'coffee', category: 'coffee', craftProfile: 'iced_coffee', duration: 7, recipe: { beans: 1 }, description: '濃いめに抽出して氷で冷やす一杯。氷は製氷機で用意。', color: '#694d39', icon: 'coffee', developmentCost: 3500 }),
  menu({ id: 'iced_latte', name: 'アイスカフェラテ', basePrice: 700, station: 'coffee', category: 'coffee', craftProfile: 'iced_latte', duration: 7, recipe: { beans: 1, milk: 1 }, description: '冷たいミルクと氷にエスプレッソを重ねる。', color: '#c6ad89', icon: 'cup', developmentCost: 4500 }),
  menu({ id: 'cappuccino', name: 'カプチーノ', basePrice: 700, station: 'coffee', category: 'coffee', craftProfile: 'cappuccino', duration: 9, recipe: { beans: 1, milk: 1 }, description: '空気を含ませたミルクの泡を丁寧に仕上げる。', color: '#d6bc9b', icon: 'cup', developmentCost: 5000 }),
  menu({ id: 'flat_white', name: 'フラットホワイト', basePrice: 740, station: 'coffee', category: 'coffee', craftProfile: 'flat_white', duration: 9, recipe: { beans: 1, milk: 1 }, description: '薄く滑らかなフォームでコーヒーの味を引き立てる。', color: '#bd9e7d', icon: 'cup', developmentCost: 5500 }),
  menu({ id: 'tea', name: 'アールグレイ', basePrice: 560, station: 'coffee', category: 'coffee', craftProfile: 'tea', duration: 6, recipe: { tea: 1 }, description: 'ベルガモットの香りを、蒸らし時間で引き出す。', color: '#b8753e', icon: 'cup', developmentCost: 3000 }),
  menu({ id: 'milk_tea', name: 'ミルクティー', basePrice: 650, station: 'coffee', category: 'coffee', craftProfile: 'milk_tea', duration: 8, recipe: { tea: 2, milk: 1 }, description: '濃く淹れた紅茶に温かいミルクを合わせる。', color: '#bf9770', icon: 'cup', developmentCost: 4000 }),
  menu({ id: 'cocoa', name: 'ホットココア', basePrice: 680, station: 'coffee', category: 'coffee', craftProfile: 'cocoa', duration: 8, recipe: { cocoa: 1, milk: 1 }, description: 'ココアを練り、ミルクで滑らかにのばす。', color: '#956748', icon: 'cup', developmentCost: 4000 }),
  menu({ id: 'hot_milk', name: 'ホットミルク', basePrice: 480, station: 'coffee', category: 'coffee', craftProfile: 'milk', duration: 5, recipe: { milk: 1 }, description: '温めすぎず、自然な甘みを残す。', color: '#e3d7bc', icon: 'cup', developmentCost: 2500 }),
  menu({ id: 'jam_toast', name: 'いちごジャムトースト', basePrice: 600, station: 'kitchen', category: 'kitchen', craftProfile: 'toast', duration: 7, recipe: { bread: 1, butter: 1, jam: 1 }, description: '焼いたパンにバターとジャムを均一に広げる。', color: '#c86c58', icon: 'toast', developmentCost: 3000 }),
  menu({ id: 'cheese_toast', name: 'チーズトースト', basePrice: 650, station: 'kitchen', category: 'kitchen', craftProfile: 'toast', duration: 9, recipe: { bread: 1, butter: 1, cheese: 2 }, description: 'チーズの溶け具合と焼き色を見極める。', color: '#d7b667', icon: 'toast', developmentCost: 3500 }),
  menu({ id: 'ham_cheese_sand', name: 'ハムチーズサンド', basePrice: 920, station: 'kitchen', category: 'kitchen', craftProfile: 'sandwich', duration: 10, recipe: { bread: 2, ham: 1, cheese: 1, greens: 1 }, description: '具材をそろえて重ね、食べやすく切り分ける。', color: '#c99782', icon: 'sandwich', developmentCost: 5000 }),
  menu({ id: 'french_toast', name: 'フレンチトースト', basePrice: 880, station: 'kitchen', category: 'kitchen', craftProfile: 'french_toast', duration: 12, recipe: { bread: 2, eggs: 1, milk: 1, butter: 1 }, description: '卵液を染み込ませ、両面を香ばしく焼き上げる。', color: '#dcb06a', icon: 'toast', developmentCost: 6000 }),
  menu({ id: 'egg_salad', name: 'たまごとリーフのサラダ', basePrice: 720, station: 'kitchen', category: 'kitchen', craftProfile: 'salad', duration: 7, recipe: { greens: 2, eggs: 1, cheese: 1 }, description: '水切りした葉物とたまごを彩りよく盛り付ける。', color: '#89a06d', icon: 'leaf', developmentCost: 4500 }),
  menu({ id: 'yogurt', name: 'ジャムヨーグルト', basePrice: 480, station: 'kitchen', category: 'kitchen', craftProfile: 'yogurt', duration: 4, recipe: { yogurt: 1, jam: 1 }, description: '冷たいヨーグルトにジャムを美しく添える。', color: '#dbc3b6', icon: 'cake', developmentCost: 3000 }),
  menu({ id: 'berry_yogurt', name: 'ベリーヨーグルト', basePrice: 580, station: 'kitchen', category: 'kitchen', craftProfile: 'yogurt', duration: 5, recipe: { yogurt: 1, berries: 1 }, description: 'ヨーグルトとベリーを量り、バランスよく盛る。', color: '#b87f9a', icon: 'cake', developmentCost: 3500 }),
  menu({ id: 'berry_cake', name: 'ベリーチーズケーキ', basePrice: 780, station: 'kitchen', category: 'kitchen', craftProfile: 'cake', duration: 6, recipe: { cake: 1, berries: 1 }, description: 'チーズケーキにベリーを添えたデザートプレート。', color: '#bd8392', icon: 'cake', developmentCost: 6000 }),
]);

export const INITIAL_STOCK = freeze({ beans: 54, milk: 18, matcha: 0, bread: 24, butter: 45, eggs: 10, greens: 10, cake: 0, tea: 0, cocoa: 0, jam: 0, cheese: 0, ham: 0, yogurt: 0, berries: 0 });
export const DEFAULT_OPENING_PLAN = freeze({
  locationId: 'residential', sizeId: 'small', propertyType: 'fitted',
  equipment: { coffee: 'basic', kitchen: 'basic', refrigeration: 'basic', washing: 'basic' },
  ownCapital: 3000000, workingCapitalMonths: 3, loanYears: 7,
});

/** Shared taste/price model. Coefficients are game assumptions, not survey data. */
export function calculateMenuEconomics({ basePrice, price = basePrice, skill, recipeLevel, freshness, equipmentBonus = 0, priceTolerance = 1 }) {
  const quality = Math.max(0, Math.min(100, 25 + skill * 0.36 + recipeLevel * 0.30 + freshness * 14 + equipmentBonus));
  const fairPrice = Math.round(basePrice * priceTolerance * (0.62 + quality * 0.0064));
  const acceptance = Math.max(0.01, Math.min(0.99, 1 / (1 + Math.exp((price / Math.max(1, fairPrice) - 1.2) * 5))));
  return { quality, fairPrice, acceptance };
}

/** Shared demand calculation used by the opening review and daily operations. */
export function calculateDemand({ baseDailyCustomers, weekdayFactor = 1, weatherFactor = 1, awareness, reputation, priceAcceptance, advertisingBoost = 0, seats, tableCount }) {
  const factors = {
    location: baseDailyCustomers, weekday: weekdayFactor, weather: weatherFactor,
    awareness: 0.55 + 0.65 * awareness, reputation: 0.65 + reputation * 0.1,
    price: priceAcceptance, advertising: 1 + advertisingBoost,
  };
  const rawPotential = Math.min(500, factors.location * factors.weekday * factors.weather * factors.awareness * factors.reputation * factors.advertising);
  const capacity = Math.floor(Math.min(seats * 9, tableCount * 9 * 1.85 / 0.8));
  const expected = Math.round(Math.min(capacity, rawPotential * priceAcceptance));
  const min = Math.max(0, Math.floor(expected * 0.72));
  const max = Math.min(capacity, Math.ceil(expected * 1.28));
  return { factors, potential: Math.round(rawPotential), capacity, expected, min, max, range: { min, max } };
}

export function loanPayment(principal, annualRate = LOAN_INTEREST_RATE, months = 84) {
  if (!Number.isFinite(principal) || principal < 0 || !Number.isFinite(annualRate) || annualRate < 0 || !Number.isInteger(months) || months <= 0) {
    throw new Error('借入額・年利・返済回数が正しくありません。');
  }
  if (principal === 0) return 0;
  const rate = annualRate / 12;
  return Math.round(rate === 0 ? principal / months : principal * rate / (1 - (1 + rate) ** -months));
}

const has = (object, key) => typeof key === 'string' && Object.hasOwn(object, key);
const assertMoney = (value, label, min, max) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${label}を${min.toLocaleString('ja-JP')}〜${max.toLocaleString('ja-JP')}円で指定してください。`);
  return value;
};

/** Pure quote. No cash is spent and no save is changed before final confirmation. */
export function quoteOpening(input = DEFAULT_OPENING_PLAN) {
  if (typeof input === 'string') input = { sizeId: input }; // Legacy size-only caller.
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('開業プランが正しくありません。');
  const plan = { ...DEFAULT_OPENING_PLAN, ...input, equipment: { ...DEFAULT_OPENING_PLAN.equipment, ...input.equipment } };
  if (!has(LOCATIONS, plan.locationId)) throw new Error('立地を選んでください。');
  if (!has(SHOP_SIZES, plan.sizeId)) throw new Error('店舗の規模を選んでください。');
  if (!has(PROPERTY_TYPES, plan.propertyType)) throw new Error('物件の状態を選んでください。');
  for (const category of Object.keys(EQUIPMENT_CATALOG)) {
    if (!has(EQUIPMENT_CATALOG[category], plan.equipment[category])) throw new Error('設備のランクを選んでください。');
  }
  assertMoney(plan.ownCapital, '自己資金', 0, 100000000);
  if (![3, 6].includes(plan.workingCapitalMonths)) throw new Error('運転資金は3か月または6か月で選んでください。');
  if (![5, 7, 10].includes(plan.loanYears)) throw new Error('返済期間は5・7・10年から選んでください。');
  const shop = SHOP_SIZES[plan.sizeId];
  const place = LOCATIONS[plan.locationId];
  const property = PROPERTY_TYPES[plan.propertyType];
  const selections = Object.entries(plan.equipment).filter(([category]) => has(EQUIPMENT_CATALOG, category)).map(([category, rank]) => ({ category, rank, ...EQUIPMENT_CATALOG[category][rank] }));
  const equipmentItems = selections.flatMap((selection) => selection.items.map((entry) => ({ ...entry, category: selection.category, rank: selection.rank })));
  const equipmentCost = equipmentItems.reduce((sum, entry) => sum + entry.price, 0);
  const maintenanceMonthly = selections.reduce((sum, entry) => sum + entry.maintenanceMonthly, 0);
  const monthlyRent = shop.tsubo * place.rentPerTsubo;
  const monthlyUtilities = shop.monthlyUtilities;
  const monthlyOther = shop.monthlyOther + maintenanceMonthly;
  const estimatedMonthlyFixed = monthlyRent + monthlyUtilities + monthlyOther;
  const fitoutCost = shop.tsubo * property.fitoutPerTsubo;
  const furnitureCost = shop.furnitureCost;
  const deposit = monthlyRent * place.depositMonths;
  const leaseFees = monthlyRent * 2;
  const prepaidRent = monthlyRent;
  const openingStock = Object.fromEntries(Object.entries(INITIAL_STOCK).map(([id, quantity]) => [id, Math.ceil(quantity * shop.initialStockMultiplier / INGREDIENTS[id].pack) * INGREDIENTS[id].pack]));
  const openingStockCost = Object.entries(openingStock).reduce((sum, [id, quantity]) => sum + quantity * INGREDIENTS[id].cost, 0);
  const openingExpenses = 120000 + shop.tsubo * 3000;
  // The reserve covers operating bills and owner's living withdrawals. It is
  // not an upfront expense and excludes un-hired employees and loan repayments.
  const reserveCash = (estimatedMonthlyFixed + DEFAULT_OWNER_DRAW) * plan.workingCapitalMonths;
  const investment = equipmentCost + fitoutCost + furnitureCost + deposit + leaseFees + prepaidRent + openingStockCost + openingExpenses;
  const totalCost = investment + reserveCash;
  const ownCapital = plan.ownCapital;
  const loanPrincipal = Math.max(0, totalCost - ownCapital);
  const workingCash = ownCapital + loanPrincipal - investment;
  const annualRate = LOAN_INTEREST_RATE;
  const loanMonths = plan.loanYears * 12;
  const monthlyPayment = loanPayment(loanPrincipal, annualRate, loanMonths);
  const initialMenu = MENU.filter((entry) => entry.initiallyUnlocked);
  const averageTicket = Math.round(initialMenu.reduce((sum, entry) => sum + entry.basePrice, 0) / initialMenu.length);
  const averageIngredientCost = initialMenu.reduce((sum, entry) => sum + Object.entries(entry.recipe).reduce((cost, [id, quantity]) => cost + INGREDIENTS[id].cost * quantity, 0), 0) / initialMenu.length;
  const contribution = Math.max(1, averageTicket - averageIngredientCost);
  const breakEvenCustomers = Math.ceil((estimatedMonthlyFixed + monthlyPayment + DEFAULT_OWNER_DRAW) / contribution / 26);
  // Same initial skills, recipe, awareness, date and price acceptance as the
  // simulation. Physical table capacity does not create commercial demand.
  const initialAcceptance = initialMenu.reduce((sum, entry) => sum + calculateMenuEconomics({
    basePrice: entry.basePrice, skill: INITIAL_OPERATING_MODEL.skill,
    recipeLevel: INITIAL_OPERATING_MODEL.recipeLevel, freshness: 1,
    equipmentBonus: EQUIPMENT_CATALOG[entry.station][plan.equipment[entry.station]].qualityBonus,
    priceTolerance: place.priceTolerance,
  }).acceptance, 0) / initialMenu.length;
  const weekday = new Date(`${INITIAL_OPERATING_MODEL.date}T00:00:00Z`).getUTCDay();
  const openingDemand = calculateDemand({
    baseDailyCustomers: place.baseDailyCustomers, weekdayFactor: place.weekdayFactors[weekday],
    weatherFactor: 1, awareness: INITIAL_OPERATING_MODEL.awareness,
    reputation: INITIAL_OPERATING_MODEL.reputation, priceAcceptance: initialAcceptance,
    advertisingBoost: 0, seats: shop.seats, tableCount: shop.tableIds.length,
  });
  const capacityPerDay = openingDemand.capacity;
  const estimatedDailyCustomers = openingDemand.expected;
  const estimatedDailyRange = openingDemand.range;
  const items = [
    { label: '厨房機器・調理備品', amount: equipmentCost, note: '選択した機器本体・調理小物。設置配管等は内装工事側。' },
    { label: '内装・設備工事', amount: fitoutCost, note: `${property.name} ${shop.tsubo}坪×${property.fitoutPerTsubo.toLocaleString('ja-JP')}円。可動式機器・家具を除く推定。` },
    { label: '客席家具・収納', amount: furnitureCost, note: '2席分テーブル・椅子48,620円×席数/2＋収納等60,000円。' },
    { label: '物件保証金', amount: deposit, note: `家賃${place.depositMonths}か月分を預けるモデル。営業費用ではない。` },
    { label: '礼金・仲介等', amount: leaseFees, note: '家賃2か月相当の推定。契約条件により異なる。' },
    { label: '初月の前払家賃', amount: prepaidRent, note: '初月の月末に二重払いしない。' },
    { label: '開業時の食材在庫', amount: openingStockCost, note: '使用するまで在庫資産。無料補充しない。' },
    { label: '開業準備費', amount: openingExpenses, note: '手続・消耗品・写真・初期広報等のモデル見積。' },
    { label: `${plan.workingCapitalMonths}か月の運転資金`, amount: reserveCash, note: '店舗固定費と店主生活費の予備現金。未採用スタッフ・返済額は含まず、資金計画で追加確認。' },
  ];
  if (ownCapital > totalCost) items.push({ label: '自己資金の余剰（現金に保持）', amount: 0, note: `${(ownCapital - totalCost).toLocaleString('ja-JP')}円を運転資金に加算。必要資金の合計には重複加算しません。` });
  return {
    plan, sizeId: plan.sizeId, locationId: plan.locationId, propertyType: plan.propertyType,
    totalCost, equipmentCost, equipmentItems, fitoutCost, furnitureCost, deposit, leaseFees,
    prepaidRent, openingStockCost, openingStock, openingExpenses, reserveCash, workingCash,
    ownCapital, investment, loanPrincipal, annualRate, interestRate: annualRate, loanMonths,
    monthlyPayment, monthlyRent, monthlyUtilities, monthlyOther, maintenanceMonthly,
    estimatedMonthlyFixed, estimatedDailyCustomers, estimatedDailyRange, capacityPerDay,
    estimatedDemandNote: '開業初日（金曜・晴れ）・初期の認知と技能・初期価格での価格受容後の来店見込み。満席・品切れ・待ち時間で実際の会計人数は下がります。',
    averageTicket, averageIngredientCost, breakEvenCustomers, ownerDraw: DEFAULT_OWNER_DRAW,
    breakEvenNote: '26日営業・初期4商品の均等販売・店主生活費・返済込みの現金収支目安。スタッフ賃金、廃棄、広告は別。',
    items, sourceIds: [...new Set(['jfc-startup-2026', 'jfc-rate', 'jfc-loan', 'fitout', 'furniture', ...place.sourceIds, ...selections.flatMap((entry) => entry.sourceIds)])],
  };
}
