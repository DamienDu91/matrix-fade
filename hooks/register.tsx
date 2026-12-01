import { atom, read, update } from 'claude-code'
import type { Register, SessionRateLimit, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

// 0 = quota intact (pluie dense), 100 = limite atteinte (écran vide).
const used = atom({ plugin: 'matrix-fade', key: 'used' } as const, 0)

const { theme } = makeColors({
  label: 'Matrix',
  roles: { accent: '#00ff41', danger: '#ff4d4d', success: '#2bd44f', warning: '#d9c300', pro: '#7fffd4' },
  only: 'dark',
  dark: {
    gray: {
      anchors: {
        'surface-0': '#000a02',
        'surface-1': '#04140a',
        'surface-2': '#071c0e',
        'surface-3': '#0a2414',
        'text-primary': '#b8ffc8',
        'text-secondary': '#7ee69a',
        'text-muted': '#5fc47c',
      },
    },
  },
})

const LOOK: ThemeSetArgs = {
  colors: theme,
  overrideColorScheme: 'dark',
  backdrop: { scene: 'rain', glass: { blur: 6, tint: '#000a02', opacity: 0.72 } },
  style: { Text: { fontFamily: ['mono'] } },
}

const maxUsed = (limits: SessionRateLimit[]): number =>
  limits.reduce((m, l) => Math.max(m, l.percentUsed), 0)

// PRNG déterministe : la pluie ne scintille pas à chaque redessin.
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0

  return seed / 4294967296
}

const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜ0123456789Z:.=*+-<>¦'.split('')
const COLS = 56
const TRAIL = 16

type Col = { x: number; y0: number; dur: number; delay: number; glyphs: string[]; rank: number }

const makeCols = (): Col[] => {
  const r = rng(1999)
  const order = Array.from({ length: COLS }, (_, i) => i)

  for (let i = COLS - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!]
  }

  return order.map((rank, i) => ({
    x: 12 + i * (976 / COLS),
    y0: 150 + Math.floor(r() * 600),
    dur: 7 + r() * 9,
    delay: -r() * 16,
    glyphs: Array.from({ length: TRAIL }, () => GLYPHS[Math.floor(r() * GLYPHS.length)]!),
    rank,
  }))
}

const COLUMNS = makeCols()

const scene = (pct: number): string => {
  const alive = Math.ceil(COLS * Math.max(0, 1 - pct / 100))
  const parts = COLUMNS.filter(c => c.rank < alive).map(c => {
    const tspans = c.glyphs
      .map((g, k) => {
        const head = k === TRAIL - 1
        const fill = head ? '#d8ffe0' : '#00ff41'
        const op = head ? 1 : (0.1 + (0.8 * k) / TRAIL).toFixed(2)

        return `<tspan x="${c.x.toFixed(1)}" y="${c.y0 + k * 22}" fill="${fill}" opacity="${op}">${g}</tspan>`
      })
      .join('')

    return `<g class="c" style="animation-duration:${c.dur.toFixed(1)}s;animation-delay:${c.delay.toFixed(1)}s"><text font-family="monospace" font-size="20">${tspans}</text></g>`
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice"><style>.c{animation-name:fall;animation-timing-function:linear;animation-iteration-count:infinite}@keyframes fall{from{transform:translateY(-1000px)}to{transform:translateY(1100px)}}</style><rect width="1000" height="1000" fill="#000a02"/>${parts.join('')}</svg>`
}

// Terminal : une ligne de pluie sous le prompt.
const stripLine = (pct: number): string => {
  const r = rng(42)
  const width = 72
  const keep = Math.max(0, 1 - pct / 100)
  let s = ''

  for (let i = 0; i < width; i++) {
    const g = GLYPHS[Math.floor(r() * GLYPHS.length)]!
    s += r() < keep ? g : ' '
  }

  return s
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      const u = await $.session.usage()
      await update($, used, () => maxUsed(u.rateLimits))
    } catch {
      // pas de quota lisible : la pluie reste pleine
    }

    const set = await $.theme.set(LOOK)

    if (!set.isDrawn) {
      $.ui.status(set.reason)
    }

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) {
      await update($, used, () => maxUsed(e.rateLimits))
    }

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (e.props.plugin !== 'matrix-fade' || (e.surface !== 'desktop' && e.surface !== 'mobile')) {
      return next(e)
    }

    const { Svg } = $.ui.resolve(e)
    const pct = await read($, used)

    return <Svg source={scene(pct)} alt="Pluie de code verte qui s'éteint avec l'usage" isInteractive />
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const { Box, Text } = $.ui.resolve(e)
    const pct = await read($, used)

    return (
      <Box>
        {await next(e)}
        <Text color="green">{stripLine(pct)}</Text>
        <Text dimColor> {Math.round(100 - pct)}% de signal</Text>
      </Box>
    )
  })
}
