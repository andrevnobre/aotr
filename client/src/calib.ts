/** Piecewise-linear interpolation between isotonic breakpoints [score, probability], flat outside them. Shared with the server. */
export function applyCalibration(calib: Array<[number, number]>, score: number): number {
  if (!calib.length) return score;
  if (score <= calib[0][0]) return calib[0][1];
  const last = calib[calib.length - 1];
  if (score >= last[0]) return last[1];
  for (let i = 1; i < calib.length; i++) {
    const [x1, y1] = calib[i];
    if (score <= x1) {
      const [x0, y0] = calib[i - 1];
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (score - x0)) / (x1 - x0);
    }
  }
  return last[1];
}
