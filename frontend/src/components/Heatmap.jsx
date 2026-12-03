// Hour-of-day × day heatmap: night-time waste and leaks show up as bright bands at the top.
import { useMemo, useState } from 'react'
import { qty } from '../lib/format'
import { locale } from '../lib/i18n'

export default function Heatmap({ points, unit, color = 'var(--chart-spark)' }) {
  const [hover, setHover] = useState(null)
  const { days, grid, max } = useMemo(() => {
    const byDay = new Map()
    let mx = 0
    for (const p of points) {
      const d = new Date(p.t)
      const key = d.toDateString()
      if (!byDay.has(key)) byDay.set(key, { date: d, hours: Array(24).fill(null) })
      byDay.get(key).hours[d.getHours()] = p.value
      mx = Math.max(mx, p.value)
    }
    const list = [...byDay.values()]
    return { days: list, grid: list.map((x) => x.hours), max: mx || 1 }
  }, [points])

  if (!days.length) return null
  return (
    <div>
      <div className="flex gap-2">
        <div className="flex flex-col justify-between py-0.5 text-[10px] text-faint" style={{ height: 24 * 12 }}>
          {['00', '06', '12', '18', '23'].map((h) => <span key={h}>{h}:00</span>)}
        </div>
        <div className="flex flex-1 gap-[2px] overflow-x-auto" onMouseLeave={() => setHover(null)}>
          {days.map((d, di) => (
            <div key={di} className="flex min-w-[14px] flex-1 flex-col gap-[2px]">
              {grid[di].map((v, h) => (
                <div
                  key={h}
                  className="h-[10px] rounded-[2px]"
                  style={{ background: v === null ? 'var(--color-panel)' : color, opacity: v === null ? 1 : 0.08 + 0.92 * (v / max) }}
                  onMouseEnter={() => setHover({ date: d.date, h, v })}
                />
              ))}
              <div className="mt-1 text-center text-[9px] text-faint">{d.date.getDate()}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 h-4 text-xs text-dim">
        {hover && hover.v !== null && (
          <>
            {hover.date.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })},{' '}
            {String(hover.h).padStart(2, '0')}:00 → <span className="num text-ink">{qty(hover.v, unit)}</span>
          </>
        )}
      </div>
    </div>
  )
}
