# 現実の価格を参考にした経営モデル — v3 実装仕様

調査基準日：2026-12-03。実売・公表資料の観測値と、ゲームの需要・成長係数を区別する。実際の融資審査や将来の来客数を保証するモデルではない。

## 共通データ / API

`src/economy-data.js` を価格・プラン・出典の正本とする。

- `LOCATIONS`: `residential / station / city`。千葉住宅街・千葉駅前・東京商業地の比較シナリオ。税込月額坪賃料10,000 / 17,000 / 34,000円、商圏需要・客層の価格許容・曜日差を別に定義する。
- `SHOP_SIZES`: `small / medium / large`。10坪8席・15坪16席・20坪24席。4席卓を2 / 4 / 6卓。tableIds `[1,3] / [1,2,3,4] / [1,2,3,4,5,6]`。maxStaff 2 / 3 / 4。
- `PROPERTY_TYPES`: `fitted / shell`。居抜き改装とスケルトン。工事対象を明記し、可動式厨房機器と二重計上しない。
- `EQUIPMENT_CATALOG`: `coffee / kitchen / refrigeration / washing` ごとに `basic / standard / premium`。各項目は `{id,name,price,items,qualityBonus,speedFactor,capacity,maintenanceMonthly,sourceIds,assumption}`。厨房機器本体、家具、工事を分ける。
- `STAFF_ROLES`: `hall / kitchen`。採用費、立地別時給、4/6/8時間勤務、役割別最大2名。付帯負担率は概算仮定として明記。
- `INGREDIENTS`: 従来の8キーを維持。`{name,unit,cost,pack,packageLabel,shelfLifeDays,deliveryEveryDays,storage,volume}`。実際の仕入単位と料理用の換算を表示。
- `MENU`: 従来の6メニューID・station・recipe・color・iconを維持。追加 `category,basePrice,initiallyUnlocked,developmentCost`。個別の価格・販売可否・開発度はstateで保存。
- `SOURCES`, `MODEL_NOTES`, `DEFAULT_OPENING_PLAN`, `quoteOpening(plan)`, `loanPayment(principal,annualRate,months)` をexportする。

開業プランは `{locationId:'residential',sizeId:'small',propertyType:'fitted',equipment:{coffee:'basic',kitchen:'basic',refrigeration:'basic',washing:'basic'},ownCapital:3000000,workingCapitalMonths:3,loanYears:7}`。金利は年4%の比較用固定値、期間5/7/10年。借入は必要資金－自己資金から計算。年利と月返済を使用し、旧版の日利0.1%は廃止する。

quoteOpening は `plan,totalCost,equipmentCost,equipmentItems,fitoutCost,furnitureCost,deposit,leaseFees,prepaidRent,openingStockCost,openingExpenses,workingCash,ownCapital,investment,loanPrincipal,annualRate,loanMonths,monthlyPayment,monthlyRent,monthlyUtilities,monthlyOther,estimatedMonthlyFixed,estimatedDailyCustomers,breakEvenCustomers,items` を返す。itemsはレビュー画面用の `{label,amount,note}`。規模から直接来客を増やさず、商圏需要と収容上限を分ける。

## エンジンと営業

`CafeSimulation(saved=null, openingPlan=DEFAULT_OPENING_PLAN)`。`simulation.js` は上記定数も再exportし、従来の接客APIを維持する。セーブversion3。

既存UI用に維持：state `day,phase,minute,elapsed,cash,debt,reputation,inventory,pendingDelivery,lastDelivery,customers,jobs,hand,dirtyTables,totals,history,purchaseBudget,purchaseSpent,shop.sizeId,loan.balance,staff.hired,staff.shift`。hired/shift は役割ごとの人数0〜2に変更する。

接客API：`openDay,requestClosing,closeDay,nextDay,tick,takeOrder,declineOrder,startCooking,collectDish,serve,checkout,cleanTable,discardHand,availableServings,getCookingDuration,getSummary,serialize`。注文客は1〜4人の組、quantityは人数分。まとめて同じ商品を調理・配膳し、在庫と会計に人数を掛ける。UIには必ず数量を表示する。日本のカフェとして標準のチップ加算は行わない。

1日は09:00〜18:00、標準圧縮は実時間1秒=ゲーム0.6分（約15分/日）。客数は立地・曜日・天気・認知・評判・価格受容から決定し、時間帯別に来店。満席・価格不適合・品切れ・待ち時間超過を売上にせず機会損失として数える。人数と組数を区別する。現実の全カフェの平均客数と称さない。

`getDemandForecast()` は想定人数の範囲・実際の要因・収容能力を返す。品質の基礎は技能・レシピ・鮮度で、設備は主に安定性・速度・容量を改善する。

`simulateDay()` を準備中に用意する。明示的に「この日の接客工程を自動計算」する選択肢で、同じ注文・在庫・品質・待ち時間・会計エンジンを通す。売上を直接加算してはいけない。月次経営まで到達するための操作省略機能。`restDay()` は休業して当日の固定費・利息を発生させる。どちらも閉店状態で止まる。

## 月次会計

実際の日数のカレンダーを使用し、毎月1日から末日までを区切る。開始日はモデル内2027-01-01。休業でも家賃・利息・食品の期限は進む。

- 家賃・光熱費・人件費等は日々発生を計上し、月末にまとめて現金で支払う。給与は人数×実働時間×立地別時給＋概算付帯負担。
- 初月の前払家賃を二重に引かない。
- 年4%・選択期間の元利均等返済。利息を日割りで計上し、月末に利息・元金を支払う。最終回の丸めを清算。
- 未払費用、未払利息、返済待ち元金は別項目。元金の不足は既存残高に含まれ、再加算しない。
- 店主生活費は月15万円の引出し（利益計算外、設定可能）。現金不足なら引き出せた分だけを記録。
- 全額税込の簡易管理会計。税務申告・税法上の償却は再現外と表示し、「営業利益（概算）」と呼ぶ。保証金・在庫・前払仕入は費用と区別する。
- `repayLoan,hireStaff,dismissStaff,setStaffHours,expandShop,upgradeEquipment,setOwnerDraw,getFinanceOverview,getMonthlyReport`。営業中は雇用・価格・設備を変更しない。出勤人数と時間を開店時に固定する。

## メニュー / 熟練度 / SNS

個別メニューは価格、提供可否、レシピ完成度、開発進捗、売上回数を持つ。初期はcoffee/latte/toast/sandwichを提供でき、matcha/cakeは開発で解禁。既存メニューにも改良段階を設ける。

- `getMenuDetails(id)`, `setMenuPrice(id,price)`, `setMenuEnabled(id,bool)`, `developMenu(id)`, `practice(category)`。練習区分coffee/kitchen/service。
- 閉店後の持ち時間120分を共用。練習30分、開発60分、SNS投稿15分。料理の練習・開発は実際の材料を消費し、原価として記録。翌日にだけ時間回復。繰り返し操作で無限成長させない。
- 熟練上昇は上位ほど逓減し、営業経験からも少し伸びる。品質と商圏に応じた納得価格を計算し、値上げで注文率低下、品質向上で受容率改善。係数はゲームモデルと明記。
- `postSNS`, `setAdBudget(dailyAmount)`。無料投稿には時間がかかる。有料広告は現金と月の累計を使い、認知・問い合わせ・来店・顧客の満足へつながる。広告費だけで売上を保証しない。上限と逓減を設ける。

## 月1回の通常発注

`quoteOrder(cart,mode='regular')`, `placeOrder(cart,mode='regular')`, `suggestMonthlyOrder`, `setBudget`, `getProcurementOverview`。

- 通常発注は各暦月1回。月間数量・前払金・納品日程を確定。
- 豆や乾物はまとめ、生鮮品は保管期限に応じて分納。未納分は使用不可。納品済みロットのみ調理できる。
- 緊急便は必要なときに発注可能。単価割増15%・配送料1,500円・約2ゲーム時間のリードタイム（いずれもモデル仮定）。閉店後は翌朝到着。割増分を材料の取得原価、送料を経費に分ける。
- ロット別の数量・原価・期限を保存し、期限の近いものから消費。期限切れは廃棄原価。保管容量も設備で変える。
- 初期在庫も開業費として購入した資産で、無償で毎日補充しない。

## UI / 保存

既存の一人称操作を維持し、縦画面360px以上で管理シートをスクロール可能にする。開業を立地→規模/物件→設備各ランク→資金/返済のレビューへ変更。経営には日次/月次、返済、メニュー/練習、集客、雇用、店舗/設備、仕入、出典を用意する。

v3は新キー`komorebi.cafe.save.v3`へ保存する。v1/v2キーは削除・上書きしない。旧データは新しい資金モデルへの自動変換をせず、画面で旧データが残っていることと書き出しを案内する。新規開業の最終確定まではv3の既存セーブも変えない。

テストは月境界・うるう月・休業・返済・仕入分納/緊急/期限切れ・価格と品質・技能成長・SNS逓減・客数上限・自動営業・保存整合性を検証する。
