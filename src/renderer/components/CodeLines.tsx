import { useEffect, useRef } from 'react'
import type { DiffLine } from '../../shared/types'

interface Props {
  lines: DiffLine[]
  /** Line range to emphasise and scroll to. */
  focus?: LineRange
}

export interface LineRange {
  start: number
  end: number
  /** The range counts lines of the base file, for code that no longer exists. */
  old: boolean
}

export function CodeLines({ lines, focus }: Props) {
  const at = (line: DiffLine) => (focus?.old ? line.old : line.no)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!focus) return
    ref.current?.querySelector(`[data-no="${focus.start}"]`)?.scrollIntoView({ block: 'center' })
  }, [focus?.start, focus?.old, lines])
  return (
    <div className="code" ref={ref}>
      {lines.map((line, i) => {
        const no = at(line)
        const inFocus = focus && no !== null && no >= focus.start && no <= focus.end
        return (
          <div key={i} data-no={no ?? undefined} className={`code-line k${line.kind === '+' ? 'add' : line.kind === '-' ? 'del' : 'ctx'}${inFocus ? ' focus' : ''}`}>
            <span className="code-no">{line.no ?? ''}</span>
            <span className="code-sign">{line.kind === ' ' ? '' : line.kind}</span>
            <span className="code-text">{line.text || ' '}</span>
          </div>
        )
      })}
    </div>
  )
}
