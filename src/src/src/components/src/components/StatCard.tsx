import type { ReactNode } from 'react'

interface StatCardProps {
  label: string
  value: string
  note: string
  icon: ReactNode
  tone?: 'green' | 'blue' | 'amber'
}

export default function StatCard({
  label,
  value,
  note,
  icon,
  tone = 'blue',
}: StatCardProps) {
  return (
    <article className="stat-card">
      <div className="stat-top">
        <span>{label}</span>
        <span className={`stat-icon ${tone}`}>{icon}</span>
      </div>

      <strong className="stat-value">{value}</strong>
      <span className="stat-note">{note}</span>
    </article>
  )
}
