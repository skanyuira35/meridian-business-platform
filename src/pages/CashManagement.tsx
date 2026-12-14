import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowDownLeft,
  ArrowLeftRight,
  Building2,
  Landmark,
  Plus,
  RefreshCw,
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

interface CashAccount {
  cash_account_id: string
  business_id: string
  name: string
  account_type: 'cash' | 'bank' | 'mobile_money' | 'card'
  institution_name: string | null
  account_reference: string | null
  currency_code: string
  opening_balance_minor: number | string
  balance_minor: number | string
  is_active: boolean
  notes: string | null
}

interface CashTransaction {
  id: string
  business_id: string
  cash_account_id: string
  transaction_type: 'income' | 'expense' | 'transfer_in' | 'transfer_out'
  amount_minor: number | string
  description: string
  reference: string | null
  transaction_date: string
  transfer_group_id: string | null
  created_at: string
}

const today = () => new Date().toISOString().slice(0, 10)

function digits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency })
      .resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

function money(value: number | string, currency: string): string {
  const places = digits(currency)
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  }).format(Number(value) / 10 ** places)
}

function minor(value: string, currency: string, allowZero = false): string | null {
  const places = digits(currency)
  const input = value.trim()
  if (!/^\d+(\.\d+)?$/.test(input)) return null
  const [whole, fraction = ''] = input.split('.')
  if (fraction.length > places) return null
  const amount = Number(whole) * 10 ** places +
    Number((fraction + '0'.repeat(places)).slice(0, places) || 0)
  return Number.isSafeInteger(amount) && (allowZero ? amount >= 0 : amount > 0) ? String(amount) : null
}

function accountTypeLabel(type: CashAccount['account_type']): string {
  return ({
    cash: 'Cash',
    bank: 'Bank',
    mobile_money: 'Mobile money',
    card: 'Card / wallet',
  })[type]
}

function transactionLabel(type: CashTransaction['transaction_type']): string {
  return ({
    income: 'Money in',
    expense: 'Money out',
    transfer_in: 'Transfer received',
    transfer_out: 'Transfer sent',
  })[type]
}

export default function CashManagement({ business }: { business: Business }) {
  const { user } = useAuth()
  const [accounts, setAccounts] = useState<CashAccount[]>([])
  const [transactions, setTransactions] = useState<CashTransaction[]>([])
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [dialog, setDialog] = useState<'account' | 'movement' | 'transfer' | null>(null)
  const [accountForm, setAccountForm] = useState({
    name: '',
    account_type: 'cash',
    opening_balance: '0',
    institution_name: '',
    account_reference: '',
    notes: '',
  })
  const [movementForm, setMovementForm] = useState({
    cash_account_id: '',
    transaction_type: 'income',
    amount: '',
    description: '',
    transaction_date: today(),
    reference: '',
  })
  const [transferForm, setTransferForm] = useState({
    from_account_id: '',
    to_account_id: '',
    amount: '',
    transaction_date: today(),
    reference: '',
    notes: '',
  })

  const canManage = ['owner', 'admin', 'manager', 'accountant'].includes(role)

  async function loadData() {
    if (!supabase || !user) {
      setError('Your Supabase connection is unavailable.')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    const [accountsResult, transactionsResult, roleResult] = await Promise.all([
      supabase.from('cash_account_balances')
        .select('*')
        .eq('business_id', business.id)
        .order('is_active', { ascending: false })
        .order('name'),
      supabase.from('cash_transactions')
        .select('*')
        .eq('business_id', business.id)
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(150),
      supabase.from('business_memberships')
        .select('role')
        .eq('business_id', business.id)
        .eq('user_id', user.id)
        .maybeSingle(),
    ])
    const firstError = accountsResult.error ?? transactionsResult.error
    if (firstError) {
      setError(firstError.message)
      setLoading(false)
      return
    }
    const nextAccounts = (accountsResult.data ?? []) as CashAccount[]
    setAccounts(nextAccounts)
    setTransactions((transactionsResult.data ?? []) as CashTransaction[])
    setRole(roleResult.data?.role ?? '')
    if (!selectedAccountId && nextAccounts.length) {
      setSelectedAccountId(nextAccounts[0].cash_account_id)
    } else if (selectedAccountId && !nextAccounts.some(a => a.cash_account_id === selectedAccountId)) {
      setSelectedAccountId(nextAccounts[0]?.cash_account_id ?? '')
    }
    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id])

  const activeAccounts = accounts.filter(account => account.is_active)
  const totalBalance = activeAccounts.reduce((sum, account) => sum + Number(account.balance_minor), 0)
  const selectedAccount = accounts.find(account => account.cash_account_id === selectedAccountId) ?? null
  const visibleTransactions = useMemo(() => transactions.filter(transaction =>
    !selectedAccountId || transaction.cash_account_id === selectedAccountId,
  ), [transactions, selectedAccountId])

  function openAccountDialog() {
    setAccountForm({
      name: '',
      account_type: 'cash',
      opening_balance: '0',
      institution_name: '',
      account_reference: '',
      notes: '',
    })
    setError('')
    setDialog('account')
  }

  function openMovementDialog() {
    setMovementForm({
      cash_account_id: selectedAccountId || activeAccounts[0]?.cash_account_id || '',
      transaction_type: 'income',
      amount: '',
      description: '',
      transaction_date: today(),
      reference: '',
    })
    setError(activeAccounts.length ? '' : 'There are no active accounts available. Activate or create an account first.')
    setDialog('movement')
  }

  function openTransferDialog() {
    setTransferForm({
      from_account_id: selectedAccountId || activeAccounts[0]?.cash_account_id || '',
      to_account_id: activeAccounts.find(a => a.cash_account_id !== selectedAccountId)?.cash_account_id || '',
      amount: '',
      transaction_date: today(),
      reference: '',
      notes: '',
    })
    setError(activeAccounts.length >= 2 ? '' : 'A transfer needs at least two active accounts. Add or activate another account first.')
    setDialog('transfer')
  }

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const opening = minor(accountForm.opening_balance, business.currency_code, true)
    if (opening === null) {
      setError('Enter a valid opening balance using the business currency.')
      return
    }
    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('create_cash_account', {
      p_business_id: business.id,
      p_name: accountForm.name.trim(),
      p_account_type: accountForm.account_type,
      p_opening_balance_minor: opening,
      p_institution_name: accountForm.institution_name.trim() || null,
      p_account_reference: accountForm.account_reference.trim() || null,
      p_notes: accountForm.notes.trim() || null,
    })
    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }
    setDialog(null)
    setNotice('Account created successfully.')
    setSaving(false)
    await loadData()
  }

  async function recordMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const amount = minor(movementForm.amount, business.currency_code)
    if (!amount) {
      setError('Enter a valid amount greater than zero.')
      return
    }
    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('record_cash_transaction', {
      p_business_id: business.id,
      p_cash_account_id: movementForm.cash_account_id,
      p_transaction_type: movementForm.transaction_type,
      p_amount_minor: amount,
      p_description: movementForm.description.trim(),
      p_transaction_date: movementForm.transaction_date,
      p_reference: movementForm.reference.trim() || null,
    })
    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }
    setDialog(null)
    setNotice('Account transaction recorded successfully.')
    setSaving(false)
    await loadData()
  }

  async function transferFunds(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const amount = minor(transferForm.amount, business.currency_code)
    if (!amount) {
      setError('Enter a valid transfer amount greater than zero.')
      return
    }
    if (!transferForm.from_account_id || !transferForm.to_account_id ||
      transferForm.from_account_id === transferForm.to_account_id) {
      setError('Choose two different accounts.')
      return
    }
    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('transfer_between_cash_accounts', {
      p_business_id: business.id,
      p_from_account_id: transferForm.from_account_id,
      p_to_account_id: transferForm.to_account_id,
      p_amount_minor: amount,
      p_transaction_date: transferForm.transaction_date,
      p_reference: transferForm.reference.trim() || null,
      p_notes: transferForm.notes.trim() || null,
    })
    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }
    setDialog(null)
    setNotice('Transfer recorded successfully.')
    setSaving(false)
    await loadData()
  }

  return (
    <div className="min-h-full space-y-6 rounded-2xl bg-slate-100/90 p-3 sm:p-5 dark:bg-slate-950">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">BUSINESS FINANCE / STAGE 2.10</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">Bank & Cash Management</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
            Track cash, bank and mobile money accounts, record movements and transfer funds between accounts.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void loadData()} disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            <RefreshCw size={16} /> Refresh
          </button>
          {canManage && <>
            <button type="button" onClick={openAccountDialog}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
              <Plus size={16} /> Add account
            </button>
            <button type="button" onClick={openMovementDialog}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 dark:bg-indigo-500 dark:text-white dark:hover:bg-indigo-400">
              <ArrowDownLeft size={16} /> Record movement
            </button>
            <button type="button" onClick={openTransferDialog}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-950 hover:bg-indigo-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-100 dark:hover:bg-indigo-900">
              <ArrowLeftRight size={16} /> Transfer
            </button>
          </>}
        </div>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">Sales receipts, customer repayments, supplier payments and recorded expenses now update their selected cash accounts automatically. Use manual movements only for deposits, withdrawals or adjustments that are not already recorded elsewhere in SKM. Do not enter the same payment twice.</div>
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</div>}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <article className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between text-sm font-medium text-slate-500 dark:text-slate-400">
            Total available balance <Wallet size={19} />
          </div>
          <p className="mt-4 break-words text-2xl font-bold text-slate-900 dark:text-white">{money(totalBalance, business.currency_code)}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{activeAccounts.length} active accounts</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between text-sm font-medium text-slate-500 dark:text-slate-400">
            Accounts registered <Landmark size={19} />
          </div>
          <p className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">{accounts.length}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Cash, bank, mobile money and card wallets</p>
        </article>
      </section>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          <RefreshCw className="mx-auto mb-3 animate-spin" size={23} /> Loading accounts...
        </div>
      ) : accounts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-14 text-center dark:border-slate-700 dark:bg-slate-900">
          <Building2 size={36} className="mx-auto mb-3 text-slate-400" />
          <h2 className="font-semibold text-slate-900 dark:text-white">No accounts yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">Add your first cash, bank or mobile money account to start tracking business funds.</p>
          {canManage && <button type="button" onClick={openAccountDialog} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-slate-900"><Plus size={16} /> Add first account</button>}
        </div>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {accounts.map(account => (
              <button key={account.cash_account_id} type="button"
                onClick={() => setSelectedAccountId(account.cash_account_id)}
                className={`rounded-xl border p-4 text-left transition ${selectedAccountId === account.cash_account_id ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900 dark:border-white dark:bg-slate-800 dark:ring-white' : 'border-slate-200 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900'}`}>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {account.account_type === 'cash' ? <Wallet size={18} /> : <Landmark size={18} />}
                    {account.name}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600 dark:bg-slate-700 dark:text-slate-200">{accountTypeLabel(account.account_type)}</span>
                </div>
                {account.institution_name && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{account.institution_name}</p>}
                <p className="mt-4 break-words text-xl font-bold text-slate-900 dark:text-white">{money(account.balance_minor, business.currency_code)}</p>
                {!account.is_active && <p className="mt-1 text-xs text-amber-600">Inactive account</p>}
              </button>
            ))}
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
              <div>
                <h2 className="font-semibold text-slate-900 dark:text-white">{selectedAccount?.name ?? 'Account activity'}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">{selectedAccount ? accountTypeLabel(selectedAccount.account_type) : 'Select an account'}</p>
              </div>
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">{selectedAccount ? money(selectedAccount.balance_minor, business.currency_code) : ''}</span>
            </div>
            {visibleTransactions.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400">No transactions recorded for this account yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="px-5 py-3">Description</th><th className="px-5 py-3">Type</th><th className="px-5 py-3">Date</th><th className="px-5 py-3">Reference</th><th className="px-5 py-3 text-right">Amount</th>
                  </tr></thead>
                  <tbody>{visibleTransactions.map(transaction => {
                    const incoming = transaction.transaction_type === 'income' || transaction.transaction_type === 'transfer_in'
                    return <tr key={transaction.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                      <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-100">{transaction.description}</td>
                      <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{transactionLabel(transaction.transaction_type)}</td>
                      <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{new Date(transaction.transaction_date + 'T00:00:00').toLocaleDateString()}</td>
                      <td className="px-5 py-3 text-slate-500 dark:text-slate-400">{transaction.reference || '—'}</td>
                      <td className={`px-5 py-3 text-right font-semibold tabular-nums ${incoming ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-800 dark:text-slate-100'}`}>
                        {incoming ? '+' : '−'}{money(transaction.amount_minor, business.currency_code)}
                      </td>
                    </tr>
                  })}</tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {dialog && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setDialog(null) }}>
        <div className="my-8 w-full max-w-xl rounded-2xl border border-slate-300 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-5 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{dialog === 'account' ? 'Add account' : dialog === 'movement' ? 'Record money movement' : 'Transfer between accounts'}</h2>
            <button type="button" onClick={() => setDialog(null)} disabled={saving} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={19} /></button>
          </div>

          {dialog === 'account' && <form onSubmit={createAccount} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Account name<input required maxLength={100} value={accountForm.name} onChange={e => setAccountForm(p => ({ ...p, name: e.target.value }))} placeholder="e.g. Main cash drawer" className="mt-1 w-full rounded-lg border border-slate-400 bg-slate-50 px-3 py-2.5 text-slate-950 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-600 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-400" /></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Account type<select value={accountForm.account_type} onChange={e => setAccountForm(p => ({ ...p, account_type: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"><option value="cash">Cash</option><option value="bank">Bank</option><option value="mobile_money">Mobile money</option><option value="card">Card / wallet</option></select></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Opening balance ({business.currency_code})<input required inputMode="decimal" value={accountForm.opening_balance} onChange={e => setAccountForm(p => ({ ...p, opening_balance: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /><span className="mt-1 block text-xs font-normal text-slate-500">Enter the money already held in this account when you start using SKM.</span></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Bank / provider name (optional)<input maxLength={120} value={accountForm.institution_name} onChange={e => setAccountForm(p => ({ ...p, institution_name: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Account reference (optional — last 4 digits only)<input maxLength={80} value={accountForm.account_reference} onChange={e => setAccountForm(p => ({ ...p, account_reference: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Notes (optional)<textarea maxLength={2000} value={accountForm.notes} onChange={e => setAccountForm(p => ({ ...p, notes: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" rows={2} /></label>
            <button disabled={saving} className="w-full rounded-lg bg-indigo-700 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:cursor-wait disabled:opacity-50 dark:bg-indigo-500 dark:text-white dark:hover:bg-indigo-400">{saving ? 'Saving...' : 'Create account'}</button>
          </form>}

          {dialog === 'movement' && <form onSubmit={recordMovement} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Account<select required value={movementForm.cash_account_id} onChange={e => setMovementForm(p => ({ ...p, cash_account_id: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950">{activeAccounts.map(a => <option key={a.cash_account_id} value={a.cash_account_id}>{a.name}</option>)}</select></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Movement type<select value={movementForm.transaction_type} onChange={e => setMovementForm(p => ({ ...p, transaction_type: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"><option value="income">Money in</option><option value="expense">Money out</option></select></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Amount ({business.currency_code})<input required inputMode="decimal" value={movementForm.amount} onChange={e => setMovementForm(p => ({ ...p, amount: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Description<input required maxLength={200} value={movementForm.description} onChange={e => setMovementForm(p => ({ ...p, description: e.target.value }))} placeholder="What was this money for?" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Date<input required type="date" value={movementForm.transaction_date} onChange={e => setMovementForm(p => ({ ...p, transaction_date: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Reference (optional)<input maxLength={160} value={movementForm.reference} onChange={e => setMovementForm(p => ({ ...p, reference: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <button disabled={saving} className="w-full rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-900">{saving ? 'Saving...' : 'Record transaction'}</button>
          </form>}

          {dialog === 'transfer' && <form onSubmit={transferFunds} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">From account<select required value={transferForm.from_account_id} onChange={e => setTransferForm(p => ({ ...p, from_account_id: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950">{activeAccounts.map(a => <option key={a.cash_account_id} value={a.cash_account_id}>{a.name} — {money(a.balance_minor, business.currency_code)}</option>)}</select></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">To account<select required value={transferForm.to_account_id} onChange={e => setTransferForm(p => ({ ...p, to_account_id: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"><option value="">Select destination</option>{activeAccounts.filter(a => a.cash_account_id !== transferForm.from_account_id).map(a => <option key={a.cash_account_id} value={a.cash_account_id}>{a.name}</option>)}</select></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Amount ({business.currency_code})<input required inputMode="decimal" value={transferForm.amount} onChange={e => setTransferForm(p => ({ ...p, amount: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Date<input required type="date" value={transferForm.transaction_date} onChange={e => setTransferForm(p => ({ ...p, transaction_date: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Reference (optional)<input maxLength={160} value={transferForm.reference} onChange={e => setTransferForm(p => ({ ...p, reference: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Notes (optional)<textarea maxLength={1000} value={transferForm.notes} onChange={e => setTransferForm(p => ({ ...p, notes: e.target.value }))} rows={2} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950" /></label>
            <button disabled={saving} className="w-full rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-900">{saving ? 'Transferring...' : 'Confirm transfer'}</button>
          </form>}
        </div>
      </div>}
    </div>
  )
}
