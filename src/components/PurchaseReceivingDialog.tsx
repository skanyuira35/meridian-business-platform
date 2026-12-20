
import { useState, type FormEvent } from 'react'
import { Check, PackageCheck, X } from 'lucide-react'
import { supabase } from '../lib/Supabase'
import { useBusinessLocation } from '../contexts/LocationContext'

interface Business {
  id: string
  currency_code: string
}

interface PurchaseOrder {
  id: string
  order_number: string
}

interface OrderItem {
  id: string
  product_name_snapshot: string
  sku_snapshot: string | null
  unit_label_snapshot: string
  quantity_ordered: number | string
  quantity_received: number | string
}

interface ReceiveLine {
  purchase_order_item_id: string
  quantity_received: string
}

interface Props {
  business: Business
  order: PurchaseOrder
  items: OrderItem[]
  onClose: () => void
  onReceived: () => void
}

function generateReceiptNumber() {
  const now = new Date()
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('')

  const time = [
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('')

  return `GRN-${date}-${time}`
}

export default function PurchaseReceivingDialog({
  business,
  order,
  items,
  onClose,
  onReceived,
}: Props) {
  const { selectedLocation, selectedLocationId } = useBusinessLocation()
  const [receiptNumber, setReceiptNumber] = useState(
    generateReceiptNumber(),
  )
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<ReceiveLine[]>(
    items.map((item) => ({
      purchase_order_item_id: item.id,
      quantity_received: '',
    })),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function updateQuantity(index: number, value: string) {
    setLines((previous) =>
      previous.map((line, lineIndex) =>
        lineIndex === index
          ? { ...line, quantity_received: value }
          : line,
      ),
    )
  }

  async function submitReceipt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase) {
      setError('Your Supabase connection is unavailable.')
      return
    }

    const receivedItems = lines
      .filter((line) => Number(line.quantity_received) > 0)
      .map((line) => ({
        purchase_order_item_id: line.purchase_order_item_id,
        quantity_received: Number(line.quantity_received),
      }))

    if (receivedItems.length === 0) {
      setError('Enter a received quantity for at least one product.')
      return
    }

    for (const line of receivedItems) {
      if (
        !Number.isFinite(line.quantity_received) ||
        line.quantity_received <= 0 ||
        !/^\d+(\.\d{1,4})?$/.test(
          String(line.quantity_received),
        )
      ) {
        setError('Received quantities must be positive with up to four decimal places.')
        return
      }
    }

    if (!selectedLocationId) { setError('Select an active receiving location first.'); return }

    setSaving(true)
    setError('')

    const { error: rpcError } = await supabase.rpc(
      'receive_purchase_order_at_location',
      {
        p_business_id: business.id,
        p_order_id: order.id,
        p_location_id: selectedLocationId,
        p_receipt_number: receiptNumber.trim(),
        p_notes: notes.trim() || null,
        p_items: receivedItems,
      },
    )

    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }

    setSaving(false)
    onReceived()
  }

  return (
    <div className="catalogue-dialog-backdrop">
      <section
        className="catalogue-dialog purchase-receiving-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receiving-dialog-title"
      >
        <div className="modal-heading">
          <div>
            <p className="eyebrow">INVENTORY RECEIVING</p>
            <h2 id="receiving-dialog-title">Receive goods</h2>
            <p>Order: {order.order_number}</p>
          </div>

          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close receiving form"
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="catalogue-error">{error}</div>
        )}

        <form onSubmit={submitReceipt}>
          <label className="catalogue-field">
            <span>Receipt number *</span>
            <input
              required
              maxLength={40}
              value={receiptNumber}
              onChange={(event) =>
                setReceiptNumber(event.target.value)
              }
              placeholder="Enter receipt number"
            />
          </label>

          <div className="receiving-intro">
            <p><strong>Receiving location:</strong> {selectedLocation?.name ?? 'No active location selected'}</p>
            <PackageCheck size={20} />
            <div>
              <strong>Delivered quantities</strong>
              <p>
                Enter only the quantities physically received.
                Leave undelivered products at zero.
              </p>
            </div>
          </div>

          <div className="receiving-lines">
            {items.map((item, index) => {
              const ordered = Number(item.quantity_ordered)
              const alreadyReceived = Number(item.quantity_received)
              const remaining = Math.max(
                0,
                ordered - alreadyReceived,
              )

              return (
                <div className="receiving-line" key={item.id}>
                  <div className="receiving-product">
                    <strong>{item.product_name_snapshot}</strong>
                    {item.sku_snapshot && (
                      <small>SKU: {item.sku_snapshot}</small>
                    )}
                  </div>

                  <div className="receiving-quantities">
                    <span>
                      Ordered: {ordered} {item.unit_label_snapshot}
                    </span>
                    <span>
                      Received: {alreadyReceived} {item.unit_label_snapshot}
                    </span>
                    <strong>
                      Remaining: {remaining} {item.unit_label_snapshot}
                    </strong>
                  </div>

                  <label className="catalogue-field">
                    <span>Quantity received now</span>
                    <input
                      type="number"
                      min="0"
                      max={remaining}
                      step="0.0001"
                      value={lines[index]?.quantity_received ?? ''}
                      onChange={(event) =>
                        updateQuantity(index, event.target.value)
                      }
                      placeholder="0"
                    />
                  </label>
                </div>
              )
            })}
          </div>

          <label className="catalogue-field">
            <span>Receiving notes</span>
            <textarea
              rows={3}
              maxLength={3000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Condition of goods, shortages or other notes..."
            />
          </label>

          <div className="catalogue-modal-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>

            <button
              className="primary-button"
              type="submit"
              disabled={saving}
            >
              <Check size={16} />
              {saving ? 'Recording...' : 'Confirm receipt'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
      }
              
