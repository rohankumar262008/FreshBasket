export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'admin';
  isActive: boolean;
  lastLoginAt?: string | null;
}

export interface DashboardSummary {
  reportingTimezone: string;
  windowDays: number;
  kpis: {
    totalOrders: number;
    pendingOrders: number;
    activeDeliveries: number;
    reconciliationAlertsCount: number;
    totalCustomers: number;
    totalActiveProducts: number;
    lowStockProductsCount: number;
    grossSalesPaise: number;
    refundsTotalPaise: number;
    netRevenuePaise: number;
    capturedPaymentsCount: number;
  };
  dailySales: Array<{
    date: string;
    grossSalesPaise: number;
    refundsTotalPaise: number;
    netRevenuePaise: number;
    paymentCount: number;
  }>;
}

export interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  description?: string;
  image?: {
    url: string;
    publicId?: string;
  };
  displayOrder: number;
  isActive: boolean;
}

export interface ProductItem {
  id: string;
  name: string;
  slug: string;
  sku: string;
  description?: string;
  categoryId: string;
  unitType: string;
  unitValue: number;
  sellingPricePaise: number;
  mrpPaise: number;
  gstRateBps: number;
  stock: number;
  reservedStock: number;
  availableStock: number;
  lowStockThreshold: number;
  isActive: boolean;
  isAvailable: boolean;
}

export interface InventoryItem {
  productId: string;
  name: string;
  sku: string;
  stock: number;
  reservedStock: number;
  availableStock: number;
  lowStockThreshold: number;
  isAvailable: boolean;
  isActive: boolean;
  updatedAt?: string;
}

export interface InventoryAdjustmentItem {
  id: string;
  type: string;
  previousStock: number;
  quantityDelta: number;
  newStock: number;
  reason: string;
  createdAt: string;
}

export interface OrderItemSummary {
  id: string;
  orderNumber: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  reconciliationStatus: string;
  deliveryPartnerId?: string | null;
  pricing: {
    subtotalPaise: number;
    discountPaise: number;
    deliveryFeePaise: number;
    taxPaise: number;
    totalAmountPaise: number;
  };
  shippingAddressSnapshot?: {
    recipientName?: string;
    phone?: string;
    line1?: string;
    city?: string;
  };
  createdAt: string;
}

export interface DeliveryPartnerItem {
  id: string;
  name: string;
  phone: string;
  vehicleType: string;
  vehicleNumber: string;
  isAvailable: boolean;
  isVerified: boolean;
  isActive: boolean;
  maxActiveDeliveries: number;
  activeDeliveriesCount: number;
  completedDeliveries: number;
  earningsTotalPaise: number;
  pendingPayoutPaise: number;
  paidOutTotalPaise: number;
  codCashCollectedPaise: number;
  codCashDepositedPaise: number;
  codPendingDepositPaise: number;
}

export interface CodCollectionItem {
  id: string;
  orderId: string;
  orderNumber: string;
  amountPaise: number;
  status: string;
  collectedAt: string;
}

export interface CodDepositItem {
  id: string;
  amountPaise: number;
  referenceNumber: string;
  note: string;
  depositedAt: string;
}

export interface DeliverySettlementItem {
  id: string;
  orderId: string;
  settlementRef: string;
  payoutAmountPaise: number;
  paymentMethod: string;
  payoutStatus: string;
  settledAt: string;
}

export interface DeliveryPayoutItem {
  id: string;
  amountPaise: number;
  payoutRef: string;
  method: string;
  paidAt: string;
}

export interface CustomerSummary {
  id: string;
  phone: string;
  name: string;
  email: string;
  isPhoneVerified: boolean;
  isActive: boolean;
  orderCount: number;
  totalSpentPaise: number;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  actorRole: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata?: { reason?: string; ipAddress?: string };
  createdAt: string;
}
