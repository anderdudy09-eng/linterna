/** Pixels por segundo para gastar o texto restante no tempo de fala restante. */
export function pixelsPerSecond(scrollTop: number, scrollHeight: number, clientHeight: number, speechSeconds: number): number {
  const span = Math.max(1, scrollHeight - clientHeight);
  const remainPx = Math.max(1, span - scrollTop);
  const progress = Math.min(1, Math.max(0, scrollTop / span));
  const remainSec = Math.max(0.4, speechSeconds * (1 - progress));
  return remainPx / remainSec;
}

/** Posição da rolagem pelo tempo já decorrido da gravação. */
export function scrollAt(elapsedSec: number, durationSec: number, distancePx: number): number {
  const duration = Number.isFinite(durationSec) ? Math.max(0.4, durationSec) : 0.4;
  const distance = Number.isFinite(distancePx) ? Math.max(0, distancePx) : 0;
  const elapsed = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  return Math.min(distance, (elapsed / duration) * distance);
}
export function advanceScroll(top: number, pxPerSec: number, dtSec: number, carry: number): { top: number; carry: number } {
  const dt = Number.isFinite(dtSec) ? Math.min(0.25, Math.max(0, dtSec)) : 0;
  const sum = carry + pxPerSec * dt;
  const whole = Math.trunc(sum);
  return { top: top + whole, carry: sum - whole };
}

/** Palavra cujo topo está mais perto da linha, ainda acima dela.
 * Com espelho vertical os topos deixam de crescer com o índice, então a busca não pode assumir ordem. */
export function wordAtLine(offsets: number[], lineY: number): number {
  if (!offsets.length) return 0;
  let best = -1;
  let bestTop = -Infinity;
  let closest = 0;
  let closestDist = Infinity;
  for (let i = 0; i < offsets.length; i++) {
    const top = offsets[i];
    if (top === undefined || Number.isNaN(top)) continue;
    if (top <= lineY && top >= bestTop) {
      best = i;
      bestTop = top;
    }
    const dist = Math.abs(top - lineY);
    if (dist < closestDist) {
      closest = i;
      closestDist = dist;
    }
  }
  return best === -1 ? closest : best;
}
