import { useMemo, useState } from 'react'
import { BookOpen, Search, ChevronDown, ChevronUp, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

type GuideSection = {
  id: string
  title: string
  category: string
  summary: string
  steps: string[]
  tips?: string[]
}

const guideSections: GuideSection[] = [
  {
    id: 'getting-started',
    title: 'Getting started',
    category: 'First steps',
    summary: 'Set up your workspace and learn where to begin.',
    steps: [
      'Create your SKM account and verify your email address.',
      'Complete business onboarding. Enter the business name, type, country, currency and time zone carefully.',
      'Open Overview to see your workspace and the key activity summaries available to your account.',
      'Use the main navigation to move between business modules. Start by adding products or services, customers and suppliers.'
    ],
    tips: ['Your business country, currency and time zone affect how dates and money are displayed.', 'Only create a business once. Staff invited by an owner should accept the invitation to join that existing workspace.']
  },
  {
    id: 'overview',
    title: 'Overview dashboard',
    category: 'First steps',
    summary: 'Understand the main snapshot of your business.',
    steps: [
      'Open Overview from the navigation.',
      'Review the summary cards for a quick picture of business activity.',
      'Use the quick actions and module links to move to the task you need.',
      'Treat the dashboard as a summary; open the relevant module for full records and details.'
    ]
  },
  {
    id: 'catalogue',
    title: 'Products & Services',
    category: 'Daily operations',
    summary: 'Create and maintain the items your business sells.',
    steps: [
      'Open Products & Services and choose the option to add an item.',
      'Select whether the item is a product or service, then enter its name, category and relevant pricing details.',
      'Save the item. Use search and category filters to find records later.',
      'Edit an item when its details change. Archive items you no longer offer instead of deleting historical records.',
      'Restore an archived item when you need it again.'
    ],
    tips: ['Products can be connected to inventory and stock movements. Services do not represent physical stock.']
  },
  {
    id: 'customers-suppliers',
    title: 'Customers & Suppliers',
    category: 'Daily operations',
    summary: 'Keep business contacts organized in one place.',
    steps: [
      'Open Customers & Suppliers and add a contact.',
      'Enter the contact or organisation details and select the relationship that applies.',
      'A contact can be both a customer and a supplier when that reflects the real business relationship.',
      'Search the list to open and update a contact record.',
      'Use the customer and supplier account modules for balances and account activity; this directory is the contact record.'
    ]
  },
  {
    id: 'inventory',
    title: 'Inventory',
    category: 'Daily operations',
    summary: 'Track quantities on hand and stock movements.',
    steps: [
      'Add products to your catalogue before managing their stock.',
      'Open Inventory and locate the product you want to track.',
      'Record an opening quantity or a supported stock adjustment with a clear reason.',
      'Review stock levels and movement history to understand changes.',
      'Check available stock before completing a sale. SKM can prevent a sale from being completed when stock is insufficient.'
    ],
    tips: ['Receiving purchased goods increases stock. Do not record the same delivery twice.']
  },
  {
    id: 'purchases',
    title: 'Purchases & Purchase Orders',
    category: 'Daily operations',
    summary: 'Plan supplier purchases and record incoming goods.',
    steps: [
      'Create a purchase plan or purchase record and select the supplier.',
      'Add the products, quantities and costs being purchased.',
      'Save the purchase or create a purchase order when you need to track an order with a supplier.',
      'When goods arrive, review the delivered quantities before receiving them.',
      'Complete the receiving step to update inventory, then review the purchase record and supplier account.'
    ],
    tips: ['A purchase order records what you intend to order; receiving confirms what actually arrived.']
  },
  {
    id: 'sales',
    title: 'Sales & Receipts',
    category: 'Daily operations',
    summary: 'Record sales, check stock and issue receipts.',
    steps: [
      'Open Sales and start a new sale.',
      'Select the customer when applicable and add the products or services with their quantities.',
      'Review the total and available stock. Save as a draft if the sale is not ready to complete.',
      'Complete the sale when the details are correct.',
      'Record the payment received and print or access the receipt.'
    ],
    tips: ['A completed sale and a payment are related but different records. Record only the amount actually received.']
  },
  {
    id: 'customer-accounts',
    title: 'Customer Accounts',
    category: 'Finance',
    summary: 'Monitor customer credit, repayments and statements.',
    steps: [
      'Open Customer Accounts and select the customer account.',
      'Review the outstanding balance and transaction history.',
      'Record a repayment when money is received against the customer balance.',
      'Check the updated balance and account statement after saving.'
    ],
    tips: ['Record repayments against the correct customer so the account history stays accurate.']
  },
  {
    id: 'supplier-accounts',
    title: 'Supplier Accounts & Payables',
    category: 'Finance',
    summary: 'Track supplier bills, outstanding amounts and payments.',
    steps: [
      'Open Supplier Accounts and choose the supplier.',
      'Review invoices, amounts owed and previous payments.',
      'Record a payment when you pay the supplier.',
      'Review the remaining balance and statement to confirm the account is up to date.'
    ]
  },
  {
    id: 'cash-management',
    title: 'Bank & Cash Management',
    category: 'Finance',
    summary: 'Keep track of business cash, bank and mobile money accounts.',
    steps: [
      'Create or review the accounts your business uses to hold money.',
      'Record money received or paid out against the correct account.',
      'Use transfers when moving funds between your own business accounts.',
      'Review balances and transaction history regularly.'
    ],
    tips: ['A transfer between your own accounts is not a sale or an expense.']
  },
  {
    id: 'expenses',
    title: 'Expenses',
    category: 'Finance',
    summary: 'Record operating costs and understand spending.',
    steps: [
      'Open Expenses and create a new expense.',
      'Choose the appropriate category and enter the amount, date and description.',
      'Select the payment account when the form provides that option.',
      'Save the record and review it in the expense list and reports.'
    ],
    tips: ['Keep descriptions and categories consistent so reports are useful.']
  },
  {
    id: 'reports',
    title: 'Reports',
    category: 'Finance',
    summary: 'Review business performance using recorded activity.',
    steps: [
      'Open Reports and choose the report or period you want to review.',
      'Check the date range and filters before interpreting the figures.',
      'Use sales, expense and stock information to understand performance.',
      'If a figure looks unexpected, open the source module and inspect the underlying records.'
    ],
    tips: ['Reports depend on accurate and complete records in the other modules.']
  },
  {
    id: 'team',
    title: 'Team Management',
    category: 'People & access',
    summary: 'Invite staff and manage who can access the workspace.',
    steps: [
      'Open Team and start an invitation for the person who needs access.',
      'Share the invitation link with the intended person.',
      'The invitee should sign in or create an account using the invited email address, verify it if required, and accept the invitation.',
      'Review the member list and assigned access after the person joins.',
      'Remove access when a person no longer works with the business.'
    ],
    tips: ['Only invite people who should have access to business information. Assign the least access needed for their work.']
  },
  {
    id: 'subscriptions',
    title: 'Subscriptions & Add-ons',
    category: 'Account & settings',
    summary: 'Understand plans, included limits and optional features.',
    steps: [
      'Open Subscriptions to see the current plan and the businesses covered by it.',
      'Compare the plan limits shown for staff seats, locations, catalogue items and other capacity.',
      'Review available add-ons and the plan required for each one.',
      'Submit a plan or add-on request when you need a change.',
      'Check Request history for the status of submitted requests.'
    ],
    tips: ['A request is not an activation. Changes remain pending until approved. SKM currently uses simulated subscription management and does not collect payment details.']
  },
  {
    id: 'settings',
    title: 'Settings & security',
    category: 'Account & settings',
    summary: 'Manage your account and business preferences.',
    steps: [
      'Use Settings for account preferences, business details and security controls as those settings become available in your workspace.',
      'Keep your sign-in email current and use a strong, unique password.',
      'Sign out when using a shared device.',
      'Do not share passwords, verification codes or invitation links with people who should not access the business.'
    ],
    tips: ['Some settings are still being introduced. The guide will be updated as each control becomes available.']
  },
  {
    id: 'troubleshooting',
    title: 'Troubleshooting',
    category: 'Help & support',
    summary: 'Quick checks for common issues.',
    steps: [
      'If a page does not load, refresh once and check your internet connection.',
      'If a sale cannot be completed because of insufficient stock, open Inventory and confirm that the correct product has available stock.',
      'If an invitation cannot be accepted, confirm that you are signed in with the email address the invitation was sent to. Ask the owner for a new link if it has expired.',
      'If a record is missing, check search terms, filters and archived records.',
      'If a problem continues, note the page, action and exact error message before contacting support.'
    ]
  }
]

const categories = ['All topics', 'First steps', 'Daily operations', 'Finance', 'People & access', 'Account & settings', 'Help & support']

export default function HelpGuide() {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All topics')
  const [expanded, setExpanded] = useState('getting-started')

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return guideSections.filter(section => {
      const matchesCategory = category === 'All topics' || section.category === category
      const searchable = [section.title, section.summary, section.category, ...section.steps, ...(section.tips ?? [])].join(' ').toLowerCase()
      return matchesCategory && (!term || searchable.includes(term))
    })
  }, [query, category])

  return (
    <section className="help-guide-page">
      <div className="help-guide-hero">
        <Link className="help-guide-inline-link" to="/settings">← Back to Settings</Link>
        <div className="help-guide-hero-icon"><BookOpen size={23} /></div>
        <p className="eyebrow">SKM KNOWLEDGE CENTRE</p>
        <h1>Help & User Guide</h1>
        <p>Learn how every part of Sena Krest Maven works, step by step.</p>
        <label className="help-guide-search">
          <Search size={18} />
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search modules, tasks or questions…" />
        </label>
      </div>

      <div className="help-guide-categories" aria-label="Guide categories">
        {categories.map(item => (
          <button key={item} type="button" className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item}</button>
        ))}
      </div>

      <div className="help-guide-layout">
        <div className="help-guide-list">
          <div className="help-guide-list-heading"><strong>{filtered.length} guide topics</strong><span>Choose a topic to read its instructions.</span></div>
          {filtered.length === 0 ? (
            <div className="help-guide-empty">No guide topics match that search. Try another word or category.</div>
          ) : filtered.map(section => {
            const isOpen = expanded === section.id
            return (
              <article className={`help-guide-item${isOpen ? ' open' : ''}`} key={section.id}>
                <button className="help-guide-item-trigger" type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? '' : section.id)}>
                  <span><small>{section.category}</small><strong>{section.title}</strong><em>{section.summary}</em></span>
                  {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </button>
                {isOpen && (
                  <div className="help-guide-item-content">
                    <h3>How it works</h3>
                    <ol>{section.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
                    {section.tips && <div className="help-guide-tip"><strong>Helpful notes</strong><ul>{section.tips.map(tip => <li key={tip}>{tip}</li>)}</ul></div>}
                    {section.id === 'settings' && <Link className="help-guide-inline-link" to="/settings">Open Settings <ArrowRight size={14} /></Link>}
                    {section.id === 'subscriptions' && <Link className="help-guide-inline-link" to="/subscriptions">Open Subscriptions <ArrowRight size={14} /></Link>}
                  </div>
                )}
              </article>
            )
          })}
        </div>
        <aside className="help-guide-aside">
          <strong>New to SKM?</strong>
          <p>Start with the setup guide, then work through Products & Services, Customers & Suppliers and Inventory before recording your first sale.</p>
          <Link to="/" className="help-guide-inline-link">Go to Overview <ArrowRight size={14} /></Link>
          <div className="help-guide-aside-divider" />
          <strong>Keep your records accurate</strong>
          <p>SKM brings activity from different modules together. Correct entries make your balances and reports more useful.</p>
        </aside>
      </div>
      <p className="help-guide-footnote">This guide describes the current SKM workflow. Instructions will expand as new settings and features are released.</p>
    </section>
  )
}
