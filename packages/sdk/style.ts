export const Colors = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'] as const

export type Color = (typeof Colors)[number] | (string & {})

export const Icons = {
  Check: 'check',
  X: 'x',
  Warning: 'warning',
  Info: 'info',
  Link: 'link',
  Rocket: 'rocket',
  Package: 'package',
  Scale: 'scale',
  Clock: 'clock',
  Bug: 'bug',
  Lock: 'lock',
  Shield: 'shield',
  Chart: 'chart',
  Flask: 'flask',
  Code: 'code',
  Brush: 'brush',
  Eye: 'eye',
  Globe: 'globe',
  File: 'file',
  Database: 'database',
  Branch: 'branch',
  Tag: 'tag',
  Flame: 'flame',
  Zap: 'zap',
  Sparkles: 'sparkles',
} as const

export type Icon = (typeof Icons)[keyof typeof Icons] | (string & {})

const GLYPHS: Record<string, string> = {
  check: '✅',
  x: '❌',
  warning: '⚠️',
  info: 'ℹ️',
  link: '🔗',
  rocket: '🚀',
  package: '📦',
  scale: '⚖️',
  clock: '⏱️',
  bug: '🐛',
  lock: '🔒',
  shield: '🛡️',
  chart: '📊',
  flask: '🧪',
  code: '💻',
  brush: '🎨',
  eye: '👀',
  globe: '🌐',
  file: '📄',
  database: '🗄️',
  branch: '🌿',
  tag: '🏷️',
  flame: '🔥',
  zap: '⚡',
  sparkles: '✨',
}

const DOTS: Record<string, string> = {
  red: '🔴',
  orange: '🟠',
  yellow: '🟡',
  green: '🟢',
  blue: '🔵',
  purple: '🟣',
  gray: '⚪',
}

export function glyph(icon?: string | null): string {
  return (icon && GLYPHS[icon]) || ''
}

export function dot(color?: string | null): string {
  return (color && DOTS[color]) || ''
}

export function severity(color?: string | null): 'error' | 'warning' | 'notice' {
  if (color === 'red') return 'error'
  if (color === 'orange' || color === 'yellow') return 'warning'
  return 'notice'
}
