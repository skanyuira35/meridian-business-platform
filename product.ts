import type { BusinessScopedRecord } from './business'

export interface Product extends BusinessScopedRecord {
  name: string
  sku: string | null
  barcode: string | null
  purchasePriceMinor: number
  sellingPriceMinor: number
  stockQuantity: number
  lowStockThreshold: number
  isActive: boolean
}
