// Piecewise fader taper: more travel around 0 dB, like a real console.
const TAPER: [pos: number, db: number][] = [
  [0, -100],
  [0.1, -60],
  [0.4, -20],
  [0.75, 0],
  [1, 12],
]

/** Slider resolution: fader positions run 0..FADER_STEPS. */
export const FADER_STEPS = 1000

/** Lowest fader position; the TriCaster treats this as -∞. */
export const FLOOR_DB = -100
export const CEIL_DB = 12

export function posToDb(pos: number) {
  const p = pos / FADER_STEPS
  for (let i = 1; i < TAPER.length; i++) {
    const [p0, d0] = TAPER[i - 1]
    const [p1, d1] = TAPER[i]
    if (p <= p1) return Math.round((d0 + ((p - p0) / (p1 - p0)) * (d1 - d0)) * 10) / 10
  }
  return CEIL_DB
}

export function dbToPos(db: number) {
  for (let i = 1; i < TAPER.length; i++) {
    const [p0, d0] = TAPER[i - 1]
    const [p1, d1] = TAPER[i]
    if (db <= d1) return Math.round((p0 + ((Math.max(db, d0) - d0) / (d1 - d0)) * (p1 - p0)) * FADER_STEPS)
  }
  return FADER_STEPS
}

export const clampDb = (db: number) => Math.min(CEIL_DB, Math.max(FLOOR_DB, db))

export const fmtDb = (db: number) => (db <= -99 ? '-∞' : `${db > 0 ? '+' : ''}${db.toFixed(1)}`)
