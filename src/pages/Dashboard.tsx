
import {
  ArrowUpRight,
  Boxes,
  ClipboardList,
  CreditCard,
  PackagePlus,
  ShoppingBag,
  ShoppingCart,
  Wallet,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import StatCard from '../components/StatCard'

export default function Dashboard() {
  return <>
    <div className="page-heading">
      <div>
        <p className="eyebrow">THURSDAY, YOUR BUSINESS AT A GLANCE</p>
        <h1>Good morning 👋</h1>
        <p className="page-subtitle">Here is what is happening with your business today.</p>
      </div>
      <Link className="primary-button" to="/sales"><ShoppingBag size={17}/> Record a sale</Link>
    </div>

    <section className="stats-grid" aria-label="Business summary">
      <StatCard label="Today's sales" value="KSh 0.00" note="No sales recorded today" icon={<CreditCard size={18}/>} tone="blue" />
      <StatCard label="Gross profit" value="KSh 0.00" note="Based on recorded sales" icon={<ArrowUpRight size={18}/>} tone="green" />
      <StatCard label="Total expenses" value="KSh 0.00" note="Recorded this month" icon={<Wallet size={18}/>} tone="amber" />
      <StatCard label="Products in stock" value="0" note="Add products to get started" icon={<Boxes size={18}/>} tone="blue" />
    </section>

    <section className="content-grid">
      <article className="panel activity-panel">
        <div className="panel-heading">
          <div><h2>Sales activity</h2><p>Your recent business activity will appear here.</p></div>
          <Link className="text-button" to="/reports">View reports <ArrowUpRight size={15}/></Link>
        </div>
        <div className="empty-state">
          <span className="empty-icon"><ShoppingBag size={23}/></span>
          <strong>No sales yet</strong>
          <p>When you record your first sale, your activity will show up here.</p>
          <Link className="outline-button" to="/sales">Explore sales <ArrowUpRight size={15}/></Link>
        </div>
      </article>

      <article className="panel quick-panel">
        <div className="panel-heading">
          <div><h2>Quick actions</h2><p>Common tasks, one tap away.</p></div>
        </div>
        <div className="quick-actions">
          <Link to="/catalogue" className="quick-action">
            <span className="quick-icon purple"><PackagePlus size={18}/></span>
            <span><strong>Add a product or service</strong><small>Manage your business catalogue</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/customers-suppliers" className="quick-action">
            <span className="quick-icon purple"><Users size={18}/></span>
            <span><strong>Manage customers & suppliers</strong><small>Keep your business contacts organized</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/inventory" className="quick-action">
            <span className="quick-icon green"><Boxes size={18}/></span>
            <span><strong>Manage inventory</strong><small>Monitor stock and stock movements</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/purchases" className="quick-action">
            <span className="quick-icon purple"><ShoppingCart size={18}/></span>
            <span><strong>Purchases & Plans</strong><small>Plan purchases and manage supplier orders</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/sales" className="quick-action">
            <span className="quick-icon green"><ShoppingBag size={18}/></span>
            <span><strong>Record a sale</strong><small>Track a customer purchase</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/expenses" className="quick-action">
            <span className="quick-icon amber"><ClipboardList size={18}/></span>
            <span><strong>Add an expense</strong><small>Keep business costs visible</small></span>
            <ArrowUpRight size={16}/>
          </Link>
        </div>
      </article>
    </section>

    <div className="foundation-note">
      <span className="note-dot"/>
      <span><strong>Your workspace is ready.</strong> Add your business details and first products to begin. Sample figures are not used in your records.</span>
    </div>
  </>
}
