import { clsx } from 'clsx'

type Variant = 'success' | 'warning' | 'danger' | 'neutral' | 'info'

const styles: Record<Variant, string> = {
  success: 'bg-success-50 text-success-600',
  warning: 'bg-warning-50 text-warning-600',
  danger:  'bg-danger-50 text-danger-600',
  info:    'bg-blue-50 text-blue-700',
  neutral: 'bg-gray-100 text-gray-600',
}

interface BadgeProps {
  variant?: Variant
  children: React.ReactNode
  className?: string
}

export function Badge({ variant = 'neutral', children, className }: BadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  )
}

/** Badge para fraud_score: verde < 20, amarillo 20-50, rojo > 50 */
export function FraudBadge({ score }: { score: number }) {
  const variant: Variant = score > 50 ? 'danger' : score > 20 ? 'warning' : 'success'
  const label = score > 50 ? `Sospechoso (${score})` : score > 20 ? `Revisar (${score})` : `Normal (${score})`
  return <Badge variant={variant}>{label}</Badge>
}
