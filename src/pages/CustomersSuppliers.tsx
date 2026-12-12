import Inventory from './pages/Inventory'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Archive,
  Building2,
  Check,
  Edit3,
  Mail,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/Supabase'

interface Business {
  id: string
  name: string
}

interface Contact {
  id: string
  business_id: string
  contact_type: 'individual' | 'company'
  name: string
  contact_person: string | null
  is_customer: boolean
  is_supplier: boolean
  phone: string | null
  alternate_phone: string | null
  email: string | null
  address_line1: string | null
  address_line2: string | null
  city: string | null
  region: string | null
  postal_code: string | null
  country_code: string | null
  tax_identifier: string | null
  notes: string | null
  is_active: boolean
}

interface ContactForm {
  contact_type: 'individual' | 'company'
  name: string
  contact_person: string
  is_customer: boolean
  is_supplier: boolean
  phone: string
  alternate_phone: string
  email: string
  address_line1: string
  address_line2: string
  city: string
  region: string
  postal_code: string
  country_code: string
  tax_identifier: string
  notes: string
}

const emptyForm: ContactForm = {
  contact_type: 'individual',
  name: '',
  contact_person: '',
  is_customer: true,
  is_supplier: false,
  phone: '',
  alternate_phone: '',
  email: '',
  address_line1: '',
  address_line2: '',
  city: '',
  region: '',
  postal_code: '',
  country_code: '',
  tax_identifier: '',
  notes: '',
}

type ContactFilter = 'all' | 'customer' | 'supplier' | 'both'

function optionalValue(value: string): string | null {
  const trimmed = value.trim()
  return trimmed || null
}

export default function CustomersSuppliers({
  business,
}: {
  business: Business
}) {
  const { user } = useAuth()

  const [contacts, setContacts] = useState<Contact[]>([])
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ContactFilter>('all')
  const [showArchived, setShowArchived] = useState(false)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingContact, setEditingContact] =
    useState<Contact | null>(null)

  const [form, setForm] = useState<ContactForm>(emptyForm)

  const canManage = ['owner', 'admin', 'manager'].includes(role)

  function updateForm<K extends keyof ContactForm>(
    field: K,
    value: ContactForm[K],
  ) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }))
  }

  async function loadData() {
    if (!supabase || !user) {
      setError('Your Supabase connection is unavailable.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const [contactsResult, roleResult] = await Promise.all([
      supabase
        .from('business_contacts')
        .select('*')
        .eq('business_id', business.id)
        .order('name'),

      supabase
        .from('business_memberships')
        .select('role')
        .eq('business_id', business.id)
        .eq('user_id', user.id)
        .maybeSingle(),
    ])

    if (contactsResult.error) {
      setError(contactsResult.error.message)
      setLoading(false)
      return
    }

    setContacts((contactsResult.data ?? []) as Contact[])
    setRole(roleResult.data?.role ?? '')

    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // Reload when the active business or signed-in user changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id])

  const visibleContacts = useMemo(() => {
    const search = query.trim().toLowerCase()

    return contacts.filter((contact) => {
      if (contact.is_active === showArchived) return false

      if (
        filter === 'customer' &&
        !contact.is_customer
      ) return false

      if (
        filter === 'supplier' &&
        !contact.is_supplier
      ) return false

      if (
        filter === 'both' &&
        !(contact.is_customer && contact.is_supplier)
      ) return false

      if (!search) return true

      return [
        contact.name,
        contact.contact_person,
        contact.phone,
        contact.alternate_phone,
        contact.email,
        contact.tax_identifier,
      ].some((value) =>
        value?.toLowerCase().includes(search),
      )
    })
  }, [contacts, query, filter, showArchived])

  const activeContacts = contacts.filter(
    (contact) => contact.is_active,
  )

  const customerCount = activeContacts.filter(
    (contact) => contact.is_customer,
  ).length

  const supplierCount = activeContacts.filter(
    (contact) => contact.is_supplier,
  ).length

  const bothCount = activeContacts.filter(
    (contact) => contact.is_customer && contact.is_supplier,
  ).length

  function openNewContact() {
    setEditingContact(null)
    setForm(emptyForm)
    setError('')
    setDialogOpen(true)
  }

  function openEditContact(contact: Contact) {
    setEditingContact(contact)

    setForm({
      contact_type: contact.contact_type,
      name: contact.name,
      contact_person: contact.contact_person ?? '',
      is_customer: contact.is_customer,
      is_supplier: contact.is_supplier,
      phone: contact.phone ?? '',
      alternate_phone: contact.alternate_phone ?? '',
      email: contact.email ?? '',
      address_line1: contact.address_line1 ?? '',
      address_line2: contact.address_line2 ?? '',
      city: contact.city ?? '',
      region: contact.region ?? '',
      postal_code: contact.postal_code ?? '',
      country_code: contact.country_code ?? '',
      tax_identifier: contact.tax_identifier ?? '',
      notes: contact.notes ?? '',
    })

    setError('')
    setDialogOpen(true)
  }

  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase) return

    if (!form.is_customer && !form.is_supplier) {
      setError('Select at least one contact role.')
      return
    }

    if (!form.name.trim()) {
      setError('Enter a contact or organisation name.')
      return
    }

    const countryCode = form.country_code.trim().toUpperCase()

    if (countryCode && !/^[A-Z]{2}$/.test(countryCode)) {
      setError('Country code must contain exactly two letters, such as KE or US.')
      return
    }

    setSaving(true)
    setError('')

    const payload = {
      contact_type: form.contact_type,
      name: form.name.trim(),
      contact_person: optionalValue(form.contact_person),
      is_customer: form.is_customer,
      is_supplier: form.is_supplier,
      phone: optionalValue(form.phone),
      alternate_phone: optionalValue(form.alternate_phone),
      email: optionalValue(form.email),
      address_line1: optionalValue(form.address_line1),
      address_line2: optionalValue(form.address_line2),
      city: optionalValue(form.city),
      region: optionalValue(form.region),
      postal_code: optionalValue(form.postal_code),
      country_code: countryCode || null,
      tax_identifier: optionalValue(form.tax_identifier),
      notes: optionalValue(form.notes),
    }

    const result = editingContact
      ? await supabase
          .from('business_contacts')
          .update(payload)
          .eq('business_id', business.id)
          .eq('id', editingContact.id)
      : await supabase
          .from('business_contacts')
          .insert({
            ...payload,
            business_id: business.id,
          })

    if (result.error) {
      setError(result.error.message)
      setSaving(false)
      return
    }

    setDialogOpen(false)

    setNotice(
      editingContact
        ? 'Contact updated successfully.'
        : 'Contact added successfully.',
    )

    setSaving(false)
    await loadData()
  }

  async function archiveContact(contact: Contact) {
    if (
      !supabase ||
      !window.confirm(
        `Archive "${contact.name}"? The contact will be retained for future transaction history.`,
      )
    ) return

    const { error: updateError } = await supabase
      .from('business_contacts')
      .update({ is_active: false })
      .eq('business_id', business.id)
      .eq('id', contact.id)

    if (updateError) {
      setError(updateError.message)
    } else {
      setNotice('Contact archived.')
      await loadData()
    }
  }

  async function restoreContact(contact: Contact) {
    if (
      !supabase ||
      !window.confirm(`Restore "${contact.name}"?`)
    ) return

    const { error: updateError } = await supabase
      .from('business_contacts')
      .update({ is_active: true })
      .eq('business_id', business.id)
      .eq('id', contact.id)

    if (updateError) {
      setError(updateError.message)
    } else {
      setNotice('Contact restored.')
      await loadData()
    }
  }

  function contactRoleLabel(contact: Contact) {
    if (contact.is_customer && contact.is_supplier) {
      return 'Customer & Supplier'
    }

    return contact.is_customer ? 'Customer' : 'Supplier'
  }

  function contactLocation(contact: Contact) {
    return [
      contact.city,
      contact.region,
      contact.country_code,
    ].filter(Boolean).join(', ') || '—'
  }

  return (
    <div className="catalogue-page">

      <div className="page-heading">
        <div>
          <p className="eyebrow">
            BUSINESS OPERATIONS / STAGE 2.2
          </p>

          <h1>Customers &amp; Suppliers</h1>

          <p className="page-subtitle">
            Keep your business contacts organised in one place.
          </p>
        </div>

        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={openNewContact}
          >
            <Plus size={17} /> Add contact
          </button>
        )}
      </div>

      <div className="catalogue-summary">
        <div>
          <span>Active contacts</span>
          <strong>{activeContacts.length}</strong>
        </div>

        <div>
          <span>Customers</span>
          <strong>{customerCount}</strong>
        </div>

        <div>
          <span>Suppliers</span>
          <strong>{supplierCount}</strong>
        </div>

        <div>
          <span>Both roles</span>
          <strong>{bothCount}</strong>
        </div>
      </div>

      {notice && (
        <div className="catalogue-notice">
          <Check size={16} />
          {notice}

          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setNotice('')}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {error && (
        <div className="catalogue-error">{error}</div>
      )}

      <section className="catalogue-panel">

        <div className="catalogue-toolbar">

          <div className="catalogue-tabs">
            {([
              ['all', 'All contacts'],
              ['customer', 'Customers'],
              ['supplier', 'Suppliers'],
              ['both', 'Both'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={filter === value ? 'selected' : ''}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="catalogue-search">
            <Search size={16} />

            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, phone or email"
            />
          </label>

          <label className="catalogue-archived">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(event) =>
                setShowArchived(event.target.checked)
              }
            />
            Show archived
          </label>

        </div>

        {loading ? (
          <div className="catalogue-empty">
            Loading your contacts…
          </div>
        ) : visibleContacts.length === 0 ? (
          <div className="catalogue-empty">

            <span className="catalogue-empty-icon">
              <Users size={25} />
            </span>

            <strong>
              {showArchived
                ? 'No archived contacts'
                : 'Your contact register is ready'}
            </strong>

            <p>
              {showArchived
                ? 'Archived customers and suppliers will appear here.'
                : 'Add your first customer, supplier or business partner.'}
            </p>

            {!showArchived && canManage && (
              <button
                className="outline-button"
                type="button"
                onClick={openNewContact}
              >
                <Plus size={15} /> Add your first contact
              </button>
            )}

          </div>
        ) : (
          <div className="catalogue-table-wrap">

            <table className="catalogue-table">

              <thead>
                <tr>
                  <th>Contact</th>
                  <th>Role</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>Location</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {visibleContacts.map((contact) => (
                  <tr key={contact.id}>

                    <td>
                      <strong>{contact.name}</strong>
                      <small>
                        {contact.contact_type === 'company'
                          ? 'Company'
                          : 'Individual'}
                        {contact.contact_person
                          ? ` · ${contact.contact_person}`
                          : ''}
                      </small>
                    </td>

                    <td>
                      <span className="catalogue-status active">
                        {contactRoleLabel(contact)}
                      </span>
                    </td>

                    <td>{contact.phone ?? '—'}</td>

                    <td>{contact.email ?? '—'}</td>

                    <td>{contactLocation(contact)}</td>

                    <td>
                      <span
                        className={
                          contact.is_active
                            ? 'catalogue-status active'
                            : 'catalogue-status'
                        }
                      >
                        {contact.is_active ? 'Active' : 'Archived'}
                      </span>
                    </td>

                    <td>
                      {canManage && (
                        <div className="catalogue-actions">

                          {contact.is_active && (
                            <button
                              type="button"
                              title="Edit contact"
                              onClick={() => openEditContact(contact)}
                            >
                              <Edit3 size={15} />
                            </button>
                          )}

                          {contact.is_active && (
                            <button
                              type="button"
                              title="Archive contact"
                              onClick={() => void archiveContact(contact)}
                            >
                              <Archive size={15} />
                            </button>
                          )}

                          {!contact.is_active && (
                            <button
                              type="button"
                              title="Restore contact"
                              onClick={() => void restoreContact(contact)}
                            >
                              <RotateCcw size={15} />
                            </button>
                          )}

                        </div>
                      )}
                    </td>

                  </tr>
                ))}
              </tbody>

            </table>
          </div>
        )}

      </section>

      {dialogOpen && (
        <div className="catalogue-dialog-backdrop">

          <section className="catalogue-dialog">

            <div className="catalogue-section-heading">
              <div>
                <h2>
                  {editingContact ? 'Edit contact' : 'Add contact'}
                </h2>

                <p>
                  Save a customer, supplier or both in your register.
                </p>
              </div>

              <button
                type="button"
                className="catalogue-close"
                onClick={() => setDialogOpen(false)}
                aria-label="Close dialog"
              >
                <X size={19} />
              </button>
            </div>

            <form className="catalogue-form" onSubmit={saveContact}>

              <label>
                Contact type *
                <select
                  value={form.contact_type}
                  onChange={(event) =>
                    updateForm(
                      'contact_type',
                      event.target.value as 'individual' | 'company',
                    )
                  }
                >
                  <option value="individual">Individual</option>
                  <option value="company">Company / Organisation</option>
                </select>
              </label>

              <label>
                {form.contact_type === 'company'
                  ? 'Company / organisation name *'
                  : 'Full name *'}

                <input
                  required
                  maxLength={180}
                  value={form.name}
                  onChange={(event) =>
                    updateForm('name', event.target.value)
                  }
                  placeholder={
                    form.contact_type === 'company'
                      ? 'e.g. Acme Supplies Ltd'
                      : 'e.g. Jane Doe'
                  }
                />
              </label>

              {form.contact_type === 'company' && (
                <label>
                  Contact person
                  <input
                    maxLength={160}
                    value={form.contact_person}
                    onChange={(event) =>
                      updateForm('contact_person', event.target.value)
                    }
                    placeholder="Name of the person to contact"
                  />
                </label>
              )}

              <div className="contact-role-options">
                <strong>Business relationship *</strong>

                <label>
                  <input
                    type="checkbox"
                    checked={form.is_customer}
                    onChange={(event) =>
                      updateForm('is_customer', event.target.checked)
                    }
                  />
                  Customer
                </label>

                <label>
                  <input
                    type="checkbox"
                    checked={form.is_supplier}
                    onChange={(event) =>
                      updateForm('is_supplier', event.target.checked)
                    }
                  />
                  Supplier
                </label>

                <small>
                  You can select both if this organisation or person
                  buys from and supplies your business.
                </small>
              </div>

              <div className="catalogue-form-grid">
    

                <label>
                  <span><Phone size={14} /> Phone number</span>
                  <input
                    type="tel"
                    maxLength={40}
                    value={form.phone}
                    onChange={(event) =>
                      updateForm('phone', event.target.value)
                    }
                    placeholder="Primary phone"
                  />
                </label>

                <label>
                  Alternative phone
                  <input
                    type="tel"
                    maxLength={40}
                    value={form.alternate_phone}
                    onChange={(event) =>
                      updateForm('alternate_phone', event.target.value)
                    }
                    placeholder="Optional"
                  />
                </label>
              </div>

              <label>
                <span><Mail size={14} /> Email address</span>
                <input
                  type="email"
                  maxLength={254}
                  value={form.email}
                  onChange={(event) =>
                    updateForm('email', event.target.value)
                  }
                  placeholder="name@example.com"
                />
              </label>

              <div className="contact-form-section">
                <h3>
                  <MapPin size={15} /> Address
                </h3>
              </div>

              <label>
                Address line 1
                <input
                  maxLength={200}
                  value={form.address_line1}
                  onChange={(event) =>
                    updateForm('address_line1', event.target.value)
                  }
                  placeholder="Street, building or area"
                />
              </label>

              <label>
                Address line 2
                <input
                  maxLength={200}
                  value={form.address_line2}
                  onChange={(event) =>
                    updateForm('address_line2', event.target.value)
                  }
                  placeholder="Additional address details"
                />
              </label>

              <div className="catalogue-form-grid">
                <label>
                  City / Town
                  <input
                    maxLength={100}
                    value={form.city}
                    onChange={(event) =>
                      updateForm('city', event.target.value)
                    }
                  />
                </label>

                <label>
                  State / County / Region
                  <input
                    maxLength={100}
                    value={form.region}
                    onChange={(event) =>
                      updateForm('region', event.target.value)
                    }
                  />
                </label>
              </div>

              <div className="catalogue-form-grid">
                <label>
                  Postal code
                  <input
                    maxLength={30}
                    value={form.postal_code}
                    onChange={(event) =>
                      updateForm('postal_code', event.target.value)
                    }
                  />
                </label>

                <label>
                  Country code
                  <input
                    maxLength={2}
                    value={form.country_code}
                    onChange={(event) =>
                      updateForm(
                        'country_code',
                        event.target.value.toUpperCase(),
                      )
                    }
                    placeholder="e.g. KE"
                  />
                </label>
              </div>

              <div className="contact-form-section">
                <h3>
                  <Building2 size={15} /> Additional information
                </h3>
              </div>

              <label>
                Tax identifier
                <input
                  maxLength={100}
                  value={form.tax_identifier}
                  onChange={(event) =>
                    updateForm('tax_identifier', event.target.value)
                  }
                  placeholder="Optional tax registration number"
                />
              </label>

              <label>
                Notes
                <textarea
                  maxLength={3000}
                  rows={4}
                  value={form.notes}
                  onChange={(event) =>
                    updateForm('notes', event.target.value)
                  }
                  placeholder="Optional notes about this contact"
                />
              </label>

              <div className="catalogue-dialog-actions">
                <button
                  type="button"
                  className="outline-button"
                  onClick={() => setDialogOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  className="primary-button"
                  type="submit"
                  disabled={saving}
                >
                  {saving
                    ? 'Saving…'
                    : editingContact
                      ? 'Save changes'
                      : 'Add contact'}
                </button>
              </div>

            </form>
          </section>
        </div>
      )}
    </div>
  )
}
