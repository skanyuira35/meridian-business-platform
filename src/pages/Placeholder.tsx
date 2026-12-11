import type { ReactNode } from 'react'

export default function Placeholder({ title, description, icon }: { title: string; description: string; icon: ReactNode }) {
  return (
    <div className="placeholder-page">
      <span className="placeholder-icon">{icon}</span>
      <p className="eyebrow">MERIDIAN WORKSPACE</p>
      <h1>{title}</h1>
      <p>{description}</p>
      <div className="coming-soon">This module is planned for a future development stage.</div>
    </div>
  )
}
