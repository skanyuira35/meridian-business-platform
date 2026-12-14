import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  CalendarDays,
  CreditCard,
  Edit3,
  Plus,
  RefreshCw,
  ReceiptText,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/Supabase'

interface Business {
  id: string
  name: string
  currency_code: string
}

interface Expense {
  id: string
  business_id: string
  supplier_contact_id: string | null
  cash_account_id: string | null
  description: string
  category: string
  amount_minor: number | string
  currency_code: string
  expense_date: string
  payment_method: string
  reference: string | null
  notes: string | null
  created_by: string
  created_at: string
}

interface CashAccountOption {
  cash_account_id: string
  name: string
  account_type: string
  balance_minor: number | string
}

interface Supplier {
  id: string
  name: string
}

interface ExpenseForm {
  description: string
  category: string
  amount: string
  expense_date: string
  payment_method: string
  cash_account_id: string
  supplier_contact_id: string
  reference: string
  notes: string
}

const categories = [
  'Rent',
  'Utilities',
  'Transport',
  'Salaries',
  'Marketing',
  'Maintenance',
  'Office expenses',
  'Insurance',
  'Taxes and fees',
  'Other',
]

const emptyForm: ExpenseForm = {
  description: '',
  category: 'Other',
  amount: '',
  expense_date: new Date().toLocaleDateString('en-CA'),
  payment_method: 'cash',
  cash_account_id: '',
  supplier_contact_id: '',
  reference: '',
  notes: '',
}

function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

function toMinorUnits(value: string, currency: string): number | null {
  const digits = currencyDigits(currency)
  const input = value.trim()

  if (!/^\d+(\.\d+)?$/.test(input)) return null

  const [whole, fraction = ''] = input.split('.')
  if (fraction.length > digits) return null

  const amount = Number(whole) * 10 ** digits +
    Number((fraction + '0'.repeat(digits)).slice(0, digits) || 0)

  return Number.isSafeInteger(amount) && amount > 0 ? amount : null
}

function money(value: number, currency: string): string {
  const digits = currencyDigits(currency)
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value / 10 ** digits)
}

function optionalValue(value: string): string | null {
  return value.trim() || null
}

function paymentLabel(method: string): string {
  const labels: Record<string, string> = {
    cash: 'Cash',
    mobile_money: 'Mobile money',
    card: 'Card',
    bank_transfer: 'Bank transfer',
    other: 'Other',
  }
  return labels[method] ?? method
}

export default function Expenses({ business }: { business: Business }) {
  const { user } = useAuth()
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [cashAccounts, setCashAccounts] = useState<CashAccountOption[]>([])
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)
  const [form, setForm] = useState<ExpenseForm>(emptyForm)

  const currency = business.currency_code
  const canCreate = ['owner', 'admin', 'manager', 'accountant'].includes(role)
  const canDelete = ['owner', 'admin', 'accountant'].includes(role)

  function updateForm<K extends keyof ExpenseForm>(
    field: K,
    value: ExpenseForm[K],
  ) {
    setForm(previous => ({ ...previous, [field]: value }))
  }

  async function loadData() {
    if (!supabase || !user) {
      setError('Your Supabase connection is unavailable.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const [expensesResult, suppliersResult, cashAccountsResult, roleResult] = await Promise.all([
      supabase
        .from('business_expenses')
        .select('*')
        .eq('business_id', business.id)
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false }),

      supabase
        .from('business_contacts')
        .select('id, name')
        .eq('business_id', business.id)
        .eq('is_supplier', true)
        .eq('is_active', true)
        .order('name'),

      supabase
        .from('cash_account_balances')
        .select('cash_account_id, name, account_type, balance_minor')
        .eq('business_id', business.id)
        .eq('is_active', true)
        .eq('currency_code', currency)
        .order('name'),

      supabase
        .from('business_memberships')
        .select('role')
        .eq('business_id', business.id)
        .eq('user_id', user.id)
        .maybeSingle(),
    ])

    const firstError = expensesResult.error ?? suppliersResult.error ?? cashAccountsResult.error

    if (firstError) {
      setError(firstError.message)
      setLoading(false)
      return
    }

    setExpenses((expensesResult.data ?? []) as Expense[])
    setSuppliers((suppliersResult.data ?? []) as Supplier[])
    setCashAccounts((cashAccountsResult.data ?? []) as CashAccountOption[])
    setRole(roleResult.data?.role ?? '')
    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id])

  const visibleExpenses = useMemo(() => {
    const search = query.trim().toLowerCase()

    return expenses.filter(expense => {
      if (categoryFilter !== 'all' && expense.category !== categoryFilter) {
        return false
      }

      if (!search) return true

      const supplier = suppliers.find(
        item => item.id === expense.supplier_contact_id,
      )

      return [
        expense.description,
        expense.category,
        expense.reference,
        supplier?.name,
      ].some(value => value?.toLowerCase().includes(search))
    })
  }, [expenses, suppliers, query, categoryFilter])

  const totalExpenses = expenses.reduce(
    (sum, expense) => sum + Number(expense.amount_minor),
    0,
  )

  const currentMonthTotal = expenses
    .filter(expense => {
      const date = new Date(expense.expense_date + 'T00:00:00')
      const now = new Date()
      return date.getFullYear() === now.getFullYear() &&
        date.getMonth() === now.getMonth()
    })
    .reduce((sum, expense) => sum + Number(expense.amount_minor), 0)

  const usedCategories = Array.from(
    new Set(expenses.map(expense => expense.category)),
  ).sort()

  function openNewExpense() {
    setEditingExpense(null)
    setForm({
      ...emptyForm,
      cash_account_id: cashAccounts[0]?.cash_account_id ?? '',
      expense_date: new Date().toLocaleDateString('en-CA'),
    })
    setError('')
    setNotice('')
    setDialogOpen(true)
  }

  function openEditExpense(expense: Expense) {
    setEditingExpense(expense)
    setForm({
      description: expense.description,
      category: expense.category,
      amount: (
        Number(expense.amount_minor) / 10 ** currencyDigits(currency)
      ).toFixed(currencyDigits(currency)),
      expense_date: expense.expense_date,
      payment_method: expense.payment_method,
      cash_account_id: expense.cash_account_id ?? cashAccounts[0]?.cash_account_id ?? '',
      supplier_contact_id: expense.supplier_contact_id ?? '',
      reference: expense.reference ?? '',
      notes: expense.notes ?? '',
    })
    setError('')
    setDialogOpen(true)
  }

  async function saveExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return

    const amountMinor = toMinorUnits(form.amount, currency)

    if (!form.description.trim()) {
      setError('Enter a description for this expense.')
      return
    }

    if (!form.category.trim()) {
      setError('Enter an expense category.')
      return
    }

    if (amountMinor === null) {
      setError(
        `Enter a valid positive amount with no more than ${currencyDigits(currency)} decimal places.`,
      )
      return
    }

    if (!form.expense_date) {
      setError('Choose the date of the expense.')
      return
    }

    if (!form.cash_account_id) {
      setError('Create or select an active cash account for this expense.')
      return
    }

    setSaving(true)
    setError('')

    const payload = {
      description: form.description.trim(),
      category: form.category.trim(),
      amount_minor: amountMinor,
      currency_code: currency,
      expense_date: form.expense_date,
      payment_method: form.payment_method,
      cash_account_id: form.cash_account_id,
      supplier_contact_id: form.supplier_contact_id || null,
      reference: optionalValue(form.reference),
      notes: optionalValue(form.notes),
    }

    const result = editingExpense
      ? await supabase
          .from('business_expenses')
          .update(payload)
          .eq('business_id', business.id)
          .eq('id', editingExpense.id)
      : await supabase
          .from('business_expenses')
          .insert({
            ...payload,
            business_id: business.id,
            created_by: user?.id,
          })

    if (result.error) {
      setError(result.error.message)
      setSaving(false)
      return
    }

    setDialogOpen(false)
    setNotice(
      editingExpense
        ? 'Expense updated successfully.'
        : 'Expense recorded successfully.',
    )
    setSaving(false)
    await loadData()
  }

  async function deleteExpense(expense: Expense) {
    if (
      !supabase ||
      !window.confirm(
        `Delete the expense "${expense.description}"? This cannot be undone.`,
      )
    ) return

    const { error: deleteError } = await supabase
      .from('business_expenses')
      .delete()
      .eq('business_id', business.id)
      .eq('id', expense.id)

    if (deleteError) {
      setError(deleteError.message)
    } else {
      setNotice('Expense deleted.')
      await loadData()
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
            BUSINESS COSTS
          </p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Expenses
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Record operating costs and keep track of where money goes.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw size={16} />
            Refresh
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={openNewExpense}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <Plus size={17} />
              Record expense
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <article className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
              Total recorded expenses
            </span>
            <span className="rounded-lg bg-slate-100 p-2 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Wallet size={19} />
            </span>
          </div>
          <p className="mt-4 break-words text-2xl font-bold text-slate-900 dark:text-white">
            {money(totalExpenses, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {expenses.length} recorded expenses
          </p>
        </article>

        <article className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
              This month
            </span>
            <span className="rounded-lg bg-slate-100 p-2 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <CalendarDays size={19} />
            </span>
          </div>
          <p className="mt-4 break-words text-2xl font-bold text-slate-900 dark:text-white">
            {money(currentMonthTotal, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Expenses dated in the current month
          </p>
        </article>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              size={17}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search description, category, supplier or reference..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={event => setCategoryFilter(event.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">All categories</option>
            {usedCategories.map(category => (
              <option key={category} value={category}>{category}</option>
            ))}
          </select>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <ReceiptText size={19} className="text-slate-500" />
            <h2 className="font-semibold text-slate-900 dark:text-white">
              Expense register
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {visibleExpenses.length} records
          </span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
            <RefreshCw className="mx-auto mb-3 animate-spin" size={23} />
            Loading expenses...
          </div>
        ) : visibleExpenses.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <ReceiptText size={34} className="mx-auto mb-3 text-slate-300" />
            <h3 className="font-semibold text-slate-800 dark:text-slate-200">
              {expenses.length === 0 ? 'No expenses recorded yet' : 'No matching expenses'}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
              {expenses.length === 0
                ? 'Record rent, utilities, transport and other operating costs here. Stock purchases remain in Purchases.'
                : 'Try changing your search or category filter.'}
            </p>
            {expenses.length === 0 && canCreate && (
              <button
                type="button"
                onClick={openNewExpense}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-slate-900"
              >
                <Plus size={16} />
                Record first expense
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  <th className="px-5 py-3">Expense</th>
                  <th className="px-5 py-3">Category</th>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Payment</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleExpenses.map(expense => {
                  const supplier = suppliers.find(
                    item => item.id === expense.supplier_contact_id,
                  )
                  return (
                    <tr
                      key={expense.id}
                      className="border-b border-slate-100 last:border-0 dark:border-slate-800"
                    >
                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-900 dark:text-white">
                          {expense.description}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {supplier?.name ?? 'No supplier'}{expense.reference ? ` · ${expense.reference}` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-slate-600 dark:text-slate-300">
                        {expense.category}
                      </td>
                      <td className="px-5 py-4 text-slate-600 dark:text-slate-300">
                        {new Date(expense.expense_date + 'T00:00:00').toLocaleDateString()}
                      </td>
                      <td className="px-5 py-4 text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1.5">
                          <CreditCard size={14} />
                          {paymentLabel(expense.payment_method)}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-right font-semibold text-slate-900 dark:text-white">
                        {money(Number(expense.amount_minor), currency)}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          {canCreate && (
                            <button
                              type="button"
                              onClick={() => openEditExpense(expense)}
                              title="Edit expense"
                              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Edit3 size={15} />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => void deleteExpense(expense)}
                              title="Delete expense"
                              className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/30"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        Operating expenses are recorded separately from supplier stock purchases.
        Reports will use these records when calculating business performance.
      </p>

      {dialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4">
          <div className="my-auto w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-700">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {editingExpense ? 'Edit expense' : 'Record an expense'}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Amounts are saved in {currency}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDialogOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close dialog"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={saveExpense} className="space-y-4 p-5">
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Description *
                  </span>
                  <input
                    required
                    maxLength={200}
                    value={form.description}
                    onChange={event => updateForm('description', event.target.value)}
                    placeholder="e.g. Shop rent for December"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Category *
                  </span>
                  <input
                    required
                    list="expense-categories"
                    maxLength={80}
                    value={form.category}
                    onChange={event => updateForm('category', event.target.value)}
                    placeholder="Choose or type a category"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <datalist id="expense-categories">
                    {categories.map(category => <option key={category} value={category} />)}
                  </datalist>
                </label>

                <label className="space-y-1.5">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Amount ({currency}) *
                  </span>
                  <input
                    required
                    inputMode="decimal"
                    value={form.amount}
                    onChange={event => updateForm('amount', event.target.value)}
                    placeholder={currencyDigits(currency) === 0 ? '0' : '0.00'}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Expense date *
                  </span>
                  <input
                    required
                    type="date"
                    value={form.expense_date}
                    onChange={event => updateForm('expense_date', event.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">Cash / bank account *</span>
                  <select required value={form.cash_account_id} onChange={event => updateForm('cash_account_id', event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                    <option value="">Choose an account</option>
                    {cashAccounts.map(account => <option key={account.cash_account_id} value={account.cash_account_id}>{account.name} · {account.account_type.replace('_', ' ')} · {money(Number(account.balance_minor), currency)}</option>)}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Payment method *
                  </span>
                  <select
                    value={form.payment_method}
                    onChange={event => updateForm('payment_method', event.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="cash">Cash</option>
                    <option value="mobile_money">Mobile money</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank transfer</option>
                    <option value="other">Other</option>
                  </select>
                </label>

                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Supplier or payee (optional)
                  </span>
                  <select
                    value={form.supplier_contact_id}
                    onChange={event => updateForm('supplier_contact_id', event.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="">No supplier selected</option>
                    {suppliers.map(supplier => (
                      <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Reference (optional)
                  </span>
                  <input
                    maxLength={160}
                    value={form.reference}
                    onChange={event => updateForm('reference', event.target.value)}
                    placeholder="Receipt, transaction or invoice number"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>

                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Notes (optional)
                  </span>
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={form.notes}
                    onChange={event => updateForm('notes', event.target.value)}
                    placeholder="Additional details..."
                    className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </label>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setDialogOpen(false)}
                  disabled={saving}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !cashAccounts.length}
                  className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  {saving ? 'Saving...' : editingExpense ? 'Save changes' : 'Save expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
