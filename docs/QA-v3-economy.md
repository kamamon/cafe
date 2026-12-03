# v3 経営・会計モデルの検証記録

検証日: 2026-12-03。対象: `src/economy-data.js` と `src/simulation.js`。以下は固定シードのゲーム内実験であり、実店舗の予測や実績ではない。参照価格と仮定の区別は [ECONOMY-RESEARCH.md](./ECONOMY-RESEARCH.md) に記録した。

## 1. 開業資金の計算

立地3種 × 規模3種 × 物件2種 × 同一設備ランク3種、全54条件を検証した。

- 開業明細の合計が `totalCost` と一致。
- `ownCapital + loanPrincipal === investment + workingCash`。
- 設備明細の合計が設備合計と一致。
- 初期食材は食材ごとの発注パックの整数倍。
- 自己資金が必要資金を超えると借入0、余剰は現金に残る。
- 不正な立地、規模、設備ランク、期間、運転資金月数、NaN金額は見積もりを拒否。
- 1,000万円・年4%・84回は月136,688円。12万円・無利息・12回は月10,000円。

## 2. 開業画面と初日予測の整合

見積もり専用の0.68倍という係数を廃止し、営業エンジンと同じ品質、納得価格、価格受容、認知、評判、曜日、天気、卓数による能力を使う。

初期条件は2027-01-01金曜日・晴れ、認知0.35、評判3.8、技能25、既存レシピ完成度45、初期価格、初期在庫の鮮度1。既定の住宅街8席では価格受容後の来店見込み**25人**、現金収支を均衡させるための概算**28人/営業日**。来店見込みは会計人数の保証ではなく、満席・品切れ・待ち時間でさらに減る。

3立地 × 3規模 × 3設備ランクの27条件で、`quoteOpening().estimatedDailyCustomers` と初期 `getDemandForecast().expected`、範囲、収容上限が一致することを確認した。

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {
  CafeSimulation, quoteOpening, LOCATIONS, SHOP_SIZES, EQUIPMENT_CATALOG,
} from './src/simulation.js';

for (const locationId of Object.keys(LOCATIONS)) {
  for (const sizeId of Object.keys(SHOP_SIZES)) {
    for (const rank of ['basic', 'standard', 'premium']) {
      const plan = {
        locationId, sizeId,
        equipment: Object.fromEntries(Object.keys(EQUIPMENT_CATALOG).map(key => [key, rank])),
      };
      const quote = quoteOpening(plan);
      const forecast = new CafeSimulation(null, plan).getDemandForecast();
      assert.equal(quote.estimatedDailyCustomers, forecast.expected);
      assert.deepEqual(quote.estimatedDailyRange, forecast.range);
      assert.equal(quote.capacityPerDay, forecast.capacity);
    }
  }
}
console.log('27条件の予測が一致');
JS
```

## 3. 90日間の経営シナリオ

2027年1〜3月の90暦日。自己資金300万円、年4%・7年返済、基本機器、居抜き改装、運転資金3か月、無雇用、日曜定休。

次の操作だけを公開API経由で実行した。残金、技能、在庫、評判を直接書き換えていない。

1. 7日に1回、販売中の初期4商品を納得価格の1.02倍付近へ10円単位で設定。
2. 毎月1日、推奨数量を1回通常発注。仕入予算は50万円。実際の支出は注文額だけ。
3. 営業日は `simulateDay()`、日曜は `restDay()`。
4. 閉店後にSNS1回と30分練習を要求。練習は接客→コーヒー→調理を交代。
5. 3日に1回、初期4メニューを順番に改良。材料・現金不足で不可能な練習・改良はAPIの判定に従いスキップ。
6. 閉店後と翌朝に毎回serialize→constructor復元し、会計と在庫の整合性を検査。

### 実行結果

| 店舗 | 月 | 会計人数/営業日 | 売上 | 利息控除後の利益（概算） | 廃棄原価 | 現金増減 |
|---|---|---:|---:|---:|---:|---:|
| 住宅街8席 | 1月 | 16.8人 | 295,450円 | -19,599円 | 20,597円 | -114,353円 |
| 同 | 2月 | 19.7人 | 338,720円 | 21,474円 | 27,162円 | -151,737円 |
| 同 | 3月 | 19.0人 | 391,110円 | 74,403円 | 16,260円 | -102,013円 |
| 住宅街16席 | 1月 | 20.5人 | 351,310円 | -49,236円 | 23,169円 | -98,421円 |
| 同 | 2月 | 27.3人 | 466,160円 | 57,802円 | 17,517円 | -142,241円 |
| 同 | 3月 | 29.7人 | 601,880円 | 179,918円 | 9,420円 | -22,047円 |
| 駅前16席 | 1月 | 32.3人 | 608,430円 | 27,385円 | 36,553円 | 51,076円 |
| 同 | 2月 | 35.0人 | 669,420円 | 87,879円 | 45,646円 | -135,748円 |
| 同 | 3月 | 40.9人 | 928,630円 | 309,703円 | 37,010円 | 90,934円 |

全条件で発注拒否0、90日間のセーブ復元に失敗0、3月末の未払費用0。3月末現金は住宅街8席590,397円、住宅街16席923,791円、駅前16席1,507,762円。

現金増減には元金返済、店主生活費月150,000円、仕入前払、初月前払家賃の消費等が含まれる。利益と同じ値にはならない。月の元利返済はそれぞれ42,593円、71,903円、95,276円。駅前16席は3月に生活費と元利返済を支払った後でも現金が増え、住宅街8席は技能を育てても席の少なさと単価・生活費負担から現金が減った。店舗選択による経営難度の違いを維持している。

これは一つの行動列であり、最適戦略の証明ではない。初日に大量採用すると給与が先行し、同じ小型店で会計人数がほとんど増えない場合がある。広告や高額設備も、それ自体が採算や売上を保証する仕様にはしない。

### 再現スクリプト

リポジトリ直下から実行する。価格・技能・仕入れ提案を調整した場合は、下の出力も再確認する。

```sh
node --input-type=module <<'JS'
import { CafeSimulation, MENU } from './src/simulation.js';

function run(label, plan = {}) {
  const sim = new CafeSimulation(null, plan);
  let minimumCash = sim.state.cash;
  const failures = [];

  for (let day = 0; day < 90; day++) {
    if (day % 7 === 0) {
      for (const menu of MENU.filter(menu => menu.initiallyUnlocked)) {
        const detail = sim.getMenuDetails(menu.id);
        sim.setMenuPrice(menu.id, Math.round(detail.fairPrice * 1.02 / 10) * 10);
      }
    }
    if (sim.state.date.endsWith('-01')) {
      const cart = sim.suggestMonthlyOrder();
      sim.setBudget(500000);
      const order = sim.placeOrder(cart);
      if (!order.ok) failures.push({ date: sim.state.date, reason: order.message });
    }

    const sunday = new Date(sim.state.date + 'T00:00:00Z').getUTCDay() === 0;
    const operating = sunday ? sim.restDay() : sim.simulateDay();
    if (!operating.ok) throw new Error(operating.message);
    sim.postSNS();
    sim.practice(['service', 'coffee', 'kitchen'][day % 3]);
    if (day % 3 === 0) {
      const initialMenus = MENU.filter(menu => menu.initiallyUnlocked);
      sim.developMenu(initialMenus[Math.floor(day / 3) % initialMenus.length].id);
    }

    new CafeSimulation(sim.serialize());
    minimumCash = Math.min(minimumCash, sim.state.cash);
    if (day < 89) {
      sim.nextDay();
      new CafeSimulation(sim.serialize());
    }
  }

  console.log(JSON.stringify({
    label, minimumCash, closingCash: sim.state.cash, payables: sim.state.debt,
    months: Object.keys(sim.state.months).map(key => {
      const month = sim.getMonthlyReport(key);
      return {
        month: key, openDays: month.openDays, paid: month.paid,
        paidPerOpenDay: +(month.paid / month.openDays).toFixed(1),
        revenue: month.revenue, netProfit: month.netProfit,
        wasteCost: month.wasteCost, researchCost: month.research,
        cashChange: month.cashChange,
        loanPayment: month.loanPrincipalPaid + month.loanInterestPaid,
        ownerDraw: month.ownerDraw,
      };
    }), failures,
  }));
}

run('住宅街8席', {});
run('住宅街16席', { sizeId: 'medium' });
run('駅前16席', { sizeId: 'medium', locationId: 'station' });
JS
```

## 4. 不足・増床・月末操作の会計境界

実際に公開APIを実行して確認した追加ケース。

| ケース | 確認結果 |
|---|---|
| 90日全休、店主引出し月100万円として資金を使い切る | 現金0、未払費用339,000円、借入元金3,084,034円、未払利息19,940円、延滞元金65,246円。延滞元金を借入へ再加算せず、全日セーブ復元可能 |
| 初月家賃の前払い | 100,000円を1度だけ消費。全休でも3か月の家賃発生300,000円、給与0。利息は営業経費と別計上 |
| 1月16日の8席→16席増床 | 月額10万円の15/31と月額15万円の16/31を合算し1月家賃125,807円。追加保証金150,000円、工事・家具1,594,480円を別資産へ計上 |
| 月末閉店後の追加返済 | 月次レポートの元金残高が最新の返済後残高と一致。現金・在庫・未払の月末スナップショットも閉店後操作に追随 |

月境界、うるう年、期限切れ、緊急便、雇用、技能上限等の自動テストは `npm test` で実行する。ここでは実装と同じ値を期待値として写すだけの検査ではなく、明細の和、資金恒等式、月額の日割り、現金と利益の区別、同じ行動からの再現性を確認した。
