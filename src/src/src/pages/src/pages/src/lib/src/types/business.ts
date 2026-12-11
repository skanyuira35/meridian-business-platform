export type BusinessType =
  | 'retail'
  | 'wholesale'
  | 'restaurant'
  | 'service'
  | 'manufacturing'
  | 'other'

export interface Business {
  id: string
  name: string
  businessType: BusinessType
  country: string
  currency: string
  ownerId: string
  createdAt: string
  updatedAt: string
}

export type BusinessRole =
  | 'owner'
  | 'admin'
  | 'manager'
  | 'staff'
  | 'viewer'

export interface BusinessMember {
  id: string
  businessId: string
  userId: string
  role: BusinessRole
  joinedAt: string
}
