/**
 * Pure FSRS v4.5/v5 spaced repetition scheduler + contextual exposure selection.
 * States: 0=New, 1=Learning, 2=Review, 3=Relearning
 * Ratings: 1=Again, 2=Hard, 3=Good, 4=Easy
 */

export const State = Object.freeze({
  New: 0,
  Learning: 1,
  Review: 2,
  Relearning: 3,
});

export const Rating = Object.freeze({
  Again: 1,
  Hard: 2,
  Good: 3,
  Easy: 4,
});

// Default FSRS-4.5 weights
const W = [
  0.4072, 1.1829, 3.1262, 15.4722, // w0..w3 initial stability for Again, Hard, Good, Easy
  7.2102, 0.5316, 1.0651, 0.0234,  // w4..w7 difficulty
  1.6160, 0.1544, 1.0824, 1.9813,  // w8..w11 recall stability
  0.0953, 0.2975, 2.2042, 0.2407,  // w12..w15 forget stability & hard penalty
  2.9466, 0.5034, 0.6567,          // w16..w18 easy bonus & short-term
];

const REQUEST_RETENTION = 0.9;
const DECAY = -0.5;
const FACTOR = Math.pow(REQUEST_RETENTION, 1 / DECAY) - 1; // ~19/81

function clampDifficulty(d) {
  return Math.min(10, Math.max(1, d));
}

function initDifficulty(rating) {
  return clampDifficulty(W[4] - Math.exp(W[5] * (rating - 1)) + 1);
}

function initStability(rating) {
  return Math.max(0.1, W[rating - 1]);
}

export function forgettingCurve(elapsedDays, stability) {
  if (!stability || stability <= 0) return 0;
  return Math.pow(1 + (FACTOR * elapsedDays) / stability, DECAY);
}

function nextIntervalDays(stability, maximumInterval = 365) {
  const raw = (stability / FACTOR) * (Math.pow(REQUEST_RETENTION, 1 / DECAY) - 1);
  return Math.min(maximumInterval, Math.max(1, Math.round(raw)));
}

function nextDifficulty(d, rating) {
  const delta = -W[6] * (rating - 3);
  const next = d + delta * ((10 - d) / 9);
  const meanReversion = W[7] * (initDifficulty(Rating.Easy) - next) + next;
  return clampDifficulty(meanReversion);
}

function nextRecallStability(d, s, r, rating) {
  const hardPenalty = rating === Rating.Hard ? W[15] : 1;
  const easyBonus = rating === Rating.Easy ? W[16] : 1;
  return Math.max(
    0.1,
    s *
      (1 +
        Math.exp(W[8]) *
          (11 - d) *
          Math.pow(s, -W[9]) *
          (Math.exp((1 - r) * W[10]) - 1) *
          hardPenalty *
          easyBonus)
  );
}

function nextForgetStability(d, s, r) {
  return Math.max(
    0.1,
    Math.min(
      s,
      W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14])
    )
  );
}

/**
 * Schedules the next card state given current state and user rating.
 */
export function scheduleReview(card, rating, now = new Date()) {
  const lastExposed = card.last_exposed_at ? new Date(card.last_exposed_at) : now;
  const elapsedDays = Math.max(0, (now.getTime() - lastExposed.getTime()) / 86400000);
  const currentState = card.fsrs_state ?? State.New;

  let stability = Number(card.fsrs_stability || 0);
  let difficulty = Number(card.fsrs_difficulty || 0);
  let reps = Number(card.reps || 0) + 1;
  let lapses = Number(card.lapses || 0);
  let nextState = currentState;
  let scheduledDays = 1;

  if (currentState === State.New) {
    difficulty = initDifficulty(rating);
    stability = initStability(rating);
    if (rating === Rating.Again) {
      nextState = State.Learning;
      scheduledDays = 0; // Due in 10 minutes
      lapses += 1;
    } else if (rating === Rating.Hard) {
      nextState = State.Learning;
      scheduledDays = 1;
    } else if (rating === Rating.Good) {
      nextState = State.Review;
      scheduledDays = Math.max(1, Math.round(stability));
    } else {
      nextState = State.Review;
      scheduledDays = Math.max(3, Math.round(stability));
    }
  } else {
    const r = forgettingCurve(elapsedDays, Math.max(0.1, stability));
    difficulty = nextDifficulty(difficulty || 5, rating);

    if (rating === Rating.Again) {
      stability = nextForgetStability(difficulty, Math.max(0.1, stability), r);
      nextState = State.Relearning;
      scheduledDays = 0; // Due in 15 minutes
      lapses += 1;
    } else {
      stability = nextRecallStability(difficulty, Math.max(0.1, stability), r, rating);
      nextState = State.Review;
      scheduledDays = nextIntervalDays(stability);
      if (rating === Rating.Hard && scheduledDays <= 1) scheduledDays = 1;
    }
  }

  const nextReviewDate =
    scheduledDays === 0
      ? new Date(now.getTime() + 10 * 60 * 1000)
      : new Date(now.getTime() + scheduledDays * 86400000);

  return {
    fsrs_state: nextState,
    fsrs_stability: Number(stability.toFixed(4)),
    fsrs_difficulty: Number(difficulty.toFixed(4)),
    fsrs_elapsed_days: Math.round(elapsedDays),
    fsrs_scheduled_days: scheduledDays,
    reps,
    lapses,
    is_stubborn: lapses >= 2 ? 1 : card.is_stubborn ? 1 : 0,
    last_exposed_at: now.toISOString(),
    next_review_at: nextReviewDate.toISOString(),
  };
}

/**
 * Computes a 0..100 familiarity score from FSRS state for UI heat-coloring.
 */
export function computeFamiliarityLevel(stateRow) {
  if (!stateRow) return 0;
  if (stateRow.fsrs_state === State.New) return 1;
  if (stateRow.fsrs_state === State.Relearning || stateRow.lapses >= 2) return 2;
  const s = Number(stateRow.fsrs_stability || 0);
  if (s < 3) return 2;
  if (s < 10) return 3;
  if (s < 25) return 4;
  return 5;
}
