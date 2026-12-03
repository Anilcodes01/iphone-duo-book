export type Spring = { position: number; velocity: number };

/** Semi-implicit integration; capped substeps keep a stalled tab from exploding. */
export function stepPaperSpring(state: Spring, target: number, elapsed: number, hard: boolean): Spring {
  const dt = Math.min(1 / 120, Math.max(0, elapsed));
  const mass = hard ? 1.65 : 1;
  const stiffness = hard ? 185 : 210;
  const damping = hard ? 34 : 25;
  const acceleration = (stiffness * (target - state.position) - damping * state.velocity) / mass;
  const velocity = state.velocity + acceleration * dt;
  return { position: state.position + velocity * dt, velocity };
}

export function shouldCompleteTurn(progress: number, velocity: number, furthestProgress = progress, crossedSpine = false): boolean {
  // Once on the far side, a release wobble cannot undo a completed crossing.
  if (crossedSpine || progress >= 0.5) return true;
  // A short intentional pull is enough; the release spring carries the rest.
  // Tiny movements and a deliberate reversal still return the sheet.
  if (progress < 0.035 || velocity < -0.45) return false;
  if (furthestProgress - progress > 0.04 && progress < furthestProgress * 0.75) return false;
  if (velocity > 0.4) return true;
  return progress + Math.max(0, velocity) * 0.12 >= 0.12;
}
