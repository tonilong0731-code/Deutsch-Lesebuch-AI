import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFamiliarityLevel, forgettingCurve, Rating, scheduleReview, State } from '../src/fsrs.js';

test('FSRS schedules a New card rated Good into Review state with >= 1 day interval', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const next = scheduleReview({ fsrs_state: State.New, reps: 0, lapses: 0 }, Rating.Good, now);
  assert.equal(next.fsrs_state, State.Review);
  assert.equal(next.reps, 1);
  assert.equal(next.lapses, 0);
  assert.ok(next.fsrs_scheduled_days >= 1);
  assert.ok(next.fsrs_stability > 0);
});

test('FSRS marks card as Relearning and stubborn after 2 lapses', () => {
  const t1 = new Date('2026-12-10T10:00:00Z');
  let card = {
    fsrs_state: State.Review,
    fsrs_stability: 6.0,
    fsrs_difficulty: 5.0,
    reps: 3,
    lapses: 1,
    last_exposed_at: '2026-12-05T10:00:00Z',
  };
  const next = scheduleReview(card, Rating.Again, t1);
  assert.equal(next.fsrs_state, State.Relearning);
  assert.equal(next.lapses, 2);
  assert.equal(next.is_stubborn, 1);
  assert.equal(next.fsrs_scheduled_days, 0);
});

test('forgettingCurve decreases monotonically over elapsed days', () => {
  const r1 = forgettingCurve(1, 5);
  const r5 = forgettingCurve(5, 5);
  const r20 = forgettingCurve(20, 5);
  assert.ok(r1 > r5);
  assert.ok(r5 > r20);
  assert.ok(Math.abs(r5 - 0.9) < 0.02);
});

test('computeFamiliarityLevel reflects FSRS stability and lapses', () => {
  assert.equal(computeFamiliarityLevel({ fsrs_state: State.New }), 1);
  assert.equal(computeFamiliarityLevel({ fsrs_state: State.Review, fsrs_stability: 12, lapses: 0 }), 4);
  assert.equal(computeFamiliarityLevel({ fsrs_state: State.Review, fsrs_stability: 30, lapses: 0 }), 5);
  assert.equal(computeFamiliarityLevel({ fsrs_state: State.Review, fsrs_stability: 15, lapses: 2 }), 2);
});
