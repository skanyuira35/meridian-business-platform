export interface Product {
  id: string
  businessId: string
  name: string
  description?: string
  sku?: string
  barcode?: string
  categoryId?: string
  unit: string
  costPrice: number
  sellingPrice: number
  stockQuantity: number
  reorderLevel: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface ProductCategory {
  id: string
  businessId: string
  name: string
  description?: string
  createdAt: string
}

export interface StockMovement {
  id: string
  businessId: string
  productId: string
  movementType: 'purchase' | 'sale' | 'adjustment' | 'return'
  quantity: number
  reference?: string
  notes?: string
  createdAt: string
}
