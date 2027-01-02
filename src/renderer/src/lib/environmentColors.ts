export const ENVIRONMENT_COLORS = ['red', 'amber', 'green', 'blue', 'purple'] as const
export type EnvironmentColor = (typeof ENVIRONMENT_COLORS)[number]

/** Written out in full so Tailwind finds the classes. */
export const DOT_CLASSES: Record<EnvironmentColor, string> = {
  red: 'bg-red-500', amber: 'bg-amber-500', green: 'bg-emerald-500', blue: 'bg-blue-500', purple: 'bg-purple-500',
}

export const TINT_CLASSES: Record<EnvironmentColor, string> = {
  red: 'border-red-500/60 bg-red-500/15 text-red-300 light:text-red-800',
  amber: 'border-amber-500/60 bg-amber-500/15 text-amber-300 light:text-amber-900',
  green: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300 light:text-emerald-800',
  blue: 'border-blue-500/60 bg-blue-500/15 text-blue-300 light:text-blue-800',
  purple: 'border-purple-500/60 bg-purple-500/15 text-purple-300 light:text-purple-800',
}

export const toEnvironmentColor = (value: unknown): EnvironmentColor | null =>
  ENVIRONMENT_COLORS.find((color) => color === value) ?? null
