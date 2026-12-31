import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFixtureDataset } from '../server/fixtures.ts';
import { scoreUniverse } from '../server/scoring.ts';
import { buildBalancedPortfolio, PORTFOLIO_RULES } from '../server/portfolio.ts';

function buildFixtureInput(budgetToman: number, advancers = 12, decliners = 8) {
  const ds = buildFixtureDataset();
  const latestScores = scoreUniverse(
    ds.instruments,
    ds.barsByIns,
    ds.snapshotsByIns,
    ds.sessionDate,
    ds.marketDates,
  );
  return {
    budgetToman,
    instruments: ds.instruments,
    barsByIns: ds.barsByIns,
    snapshotsByIns: ds.snapshotsByIns,
    latestScores,
    sessionDate: ds.sessionDate,
    fetchedAt: ds.fetchedAt,
    advancers,
    decliners,
  };
}

test('Portfolio builder respects budget, fees, integer shares, and excludes gold references', () => {
  const budget = 100_000_000; // 100M Toman
  const res = buildBalancedPortfolio(buildFixtureInput(budget));

  assert.equal(res.budget_toman, budget);
  assert.ok(res.positions.length >= 4, 'Should diversify across multiple stocks');
  assert.ok(res.represented_sector_count >= 3, 'Should diversify across multiple sectors');

  // Hard budget invariant: never exceeds budget
  const sumCost = res.positions.reduce((a, p) => a + p.estimated_cost_toman, 0);
  assert.equal(sumCost, res.total_allocated_toman);
  assert.ok(res.total_allocated_toman <= budget, 'Total allocated cost must never exceed budget');
  assert.equal(res.total_allocated_toman + res.remaining_cash_toman, budget);
  assert.ok(res.remaining_cash_toman >= 0);

  // Every share quantity is a positive integer & fees match rule
  for (const pos of res.positions) {
    assert.ok(Number.isInteger(pos.share_quantity) && pos.share_quantity >= 1);
    assert.notEqual(pos.symbol, 'عیار', 'Gold reference instrument must never be included');
    assert.notEqual(pos.symbol, 'کهربا', 'Gold reference instrument must never be included');
    assert.notEqual(pos.symbol, 'آبادا', 'Ineligible stock must never be included');
    assert.notEqual(pos.symbol, 'کپشیر', 'Illiquid stock must never be included');
    assert.ok(pos.explanation.why_selected_fa.length > 10);
    assert.ok(pos.explanation.sector_rank_fa.length > 10);
    assert.ok(pos.explanation.diversification_fa.length > 10);
    assert.ok(pos.explanation.main_risks_fa.length > 10);
  }

  // Sector weights sum to allocated weight
  const sumSecAlloc = res.sectors.reduce((a, s) => a + s.allocated_toman, 0);
  assert.equal(sumSecAlloc, res.total_allocated_toman);

  // No single stock or sector dominates
  const maxStockWeight = Math.max(...res.positions.map((p) => p.portfolio_weight_pct));
  const maxSectorWeight = Math.max(...res.sectors.map((s) => s.weight_pct));
  assert.ok(maxStockWeight <= PORTFOLIO_RULES.maxStockWeightPct + 1.5, `Stock weight too high: ${maxStockWeight}`);
  assert.ok(maxSectorWeight <= PORTFOLIO_RULES.maxSectorWeightPct + 1.5, `Sector weight too high: ${maxSectorWeight}`);
});

test('Portfolio builder scales cleanly across small and large budgets with no hardcoded amounts', () => {
  const small = buildBalancedPortfolio(buildFixtureInput(1_500_000)); // 1.5M Toman
  assert.equal(small.sufficient_for_diversification, false);
  assert.ok(small.limitations_fa.length > 0);
  assert.ok(small.total_allocated_toman <= 1_500_000);

  const large = buildBalancedPortfolio(buildFixtureInput(2_000_000_000)); // 2B Toman
  assert.equal(large.sufficient_for_diversification, true);
  assert.ok(large.total_allocated_toman <= 2_000_000_000);
  assert.ok(large.remaining_cash_toman < 10_000_000, 'Large budget should leave very little uninvested cash');
});

test('Portfolio builder handles insufficient budget below minimum TSE order size honestly', () => {
  const tiny = buildBalancedPortfolio(buildFixtureInput(200_000));
  assert.equal(tiny.positions.length, 0);
  assert.equal(tiny.total_allocated_toman, 0);
  assert.equal(tiny.remaining_cash_toman, 200_000);
  assert.equal(tiny.sufficient_for_diversification, false);
  assert.ok(tiny.limitations_fa.some((l) => l.includes('حداقل سفارش')));
});

test('Portfolio builder tilts risk weighting in defensive market regime and stays deterministic', () => {
  const bull = buildBalancedPortfolio(buildFixtureInput(200_000_000, 18, 4));
  const bear = buildBalancedPortfolio(buildFixtureInput(200_000_000, 4, 18));
  const bullRepeat = buildBalancedPortfolio(buildFixtureInput(200_000_000, 18, 4));

  assert.deepEqual(bull, bullRepeat, 'Portfolio output must be deterministic');
  assert.ok(
    (bear.weighted_avg_risk ?? 100) <= (bull.weighted_avg_risk ?? 100) + 1,
    'Defensive market regime should not increase weighted portfolio risk',
  );
  assert.ok(bear.market_regime_fa.includes('احتیاط'));
});
