export interface LaneHealthState {
  lane: string;
  healthy: boolean;
  reason?: string;
  cooldownUntil?: string;
}

const laneFailures = new Map<string, { count: number; cooldownUntil: number; lastError: string }>();

export function isLaneAvailable(lane: string): boolean {
  const entry = laneFailures.get(lane);
  if (!entry) return true;
  if (Date.now() > entry.cooldownUntil) {
    laneFailures.delete(lane);
    return true;
  }
  return false;
}

export function recordLaneSuccess(lane: string): void {
  laneFailures.delete(lane);
}

export function recordLaneFailure(lane: string, errorMsg: string): LaneHealthState {
  const prev = laneFailures.get(lane);
  const count = (prev?.count || 0) + 1;
  // Back off 15m on 1st failure, 45m on repeated failures while other lanes carry traffic
  const cooldownMs = count >= 2 ? 45 * 60 * 1000 : 15 * 60 * 1000;
  const cooldownUntil = Date.now() + cooldownMs;
  laneFailures.set(lane, { count, cooldownUntil, lastError: errorMsg.slice(0, 120) });
  return {
    lane,
    healthy: false,
    reason: errorMsg.slice(0, 120),
    cooldownUntil: new Date(cooldownUntil).toISOString(),
  };
}
