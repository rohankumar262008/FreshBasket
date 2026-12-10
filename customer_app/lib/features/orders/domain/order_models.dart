import '../../cart/domain/cart_models.dart';

class OrderItemModel {
  const OrderItemModel({
    required this.productId,
    required this.name,
    required this.sku,
    required this.imageUrl,
    required this.unit,
    required this.unitPricePaise,
    required this.quantity,
    required this.lineTotalPaise,
    required this.taxPaise,
  });

  final String productId;
  final String name;
  final String sku;
  final String imageUrl;
  final String unit;
  final int unitPricePaise;
  final int quantity;
  final int lineTotalPaise;
  final int taxPaise;

  factory OrderItemModel.fromJson(Map<String, dynamic> json) {
    return OrderItemModel(
      productId: (json['productId'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      sku: (json['sku'] as String?) ?? '',
      imageUrl: (json['imageUrl'] as String?) ?? '',
      unit: (json['unit'] as String?) ?? '',
      unitPricePaise: (json['unitPricePaise'] as num?)?.toInt() ?? 0,
      quantity: (json['quantity'] as num?)?.toInt() ?? 1,
      lineTotalPaise: (json['lineTotalPaise'] as num?)?.toInt() ?? 0,
      taxPaise: (json['taxPaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class OrderStatusEntry {
  const OrderStatusEntry({
    required this.status,
    required this.changedByRole,
    required this.note,
    required this.timestamp,
  });

  final String status;
  final String changedByRole;
  final String note;
  final DateTime? timestamp;

  factory OrderStatusEntry.fromJson(Map<String, dynamic> json) {
    return OrderStatusEntry(
      status: (json['status'] as String?) ?? '',
      changedByRole: (json['changedByRole'] as String?) ?? '',
      note: (json['note'] as String?) ?? '',
      timestamp: json['timestamp'] is String ? DateTime.tryParse(json['timestamp'] as String) : null,
    );
  }
}

class DeliveryTrackingInfo {
  const DeliveryTrackingInfo({
    required this.partnerName,
    required this.partnerPhone,
    required this.vehicleType,
    this.lat,
    this.lng,
  });

  final String partnerName;
  final String partnerPhone;
  final String vehicleType;
  final double? lat;
  final double? lng;

  factory DeliveryTrackingInfo.fromJson(Map<String, dynamic> json) {
    final loc = json['currentLocation'] as Map<String, dynamic>?;
    final coords = loc?['coordinates'] as List?;
    double? lat;
    double? lng;
    if (coords != null && coords.length >= 2) {
      lng = (coords[0] as num?)?.toDouble();
      lat = (coords[1] as num?)?.toDouble();
    } else if (loc != null) {
      lat = (loc['lat'] as num?)?.toDouble();
      lng = (loc['lng'] as num?)?.toDouble();
    }
    return DeliveryTrackingInfo(
      partnerName: (json['partnerName'] as String?) ?? '',
      partnerPhone: (json['partnerPhone'] as String?) ?? '',
      vehicleType: (json['vehicleType'] as String?) ?? '',
      lat: lat,
      lng: lng,
    );
  }
}

class OrderModel {
  const OrderModel({
    required this.id,
    required this.orderNumber,
    required this.items,
    required this.pricing,
    required this.paymentMethod,
    required this.paymentStatus,
    required this.status,
    required this.inventoryState,
    required this.cancelReason,
    required this.statusHistory,
    this.tracking,
    this.deliveryOtp,
    this.reservationExpiresAt,
    this.createdAt,
  });

  final String id;
  final String orderNumber;
  final List<OrderItemModel> items;
  final CartPricing pricing;
  final String paymentMethod;
  final String paymentStatus;
  final String status;
  final String inventoryState;
  final String cancelReason;
  final List<OrderStatusEntry> statusHistory;
  final DeliveryTrackingInfo? tracking;
  final String? deliveryOtp;
  final DateTime? reservationExpiresAt;
  final DateTime? createdAt;

  bool get canCustomerCancel =>
      status == 'AWAITING_PAYMENT' || status == 'PLACED' || status == 'CONFIRMED';

  bool get needsPayment => paymentMethod == 'RAZORPAY' && status == 'AWAITING_PAYMENT';

  factory OrderModel.fromJson(Map<String, dynamic> json) {
    final rawItems = json['items'];
    final rawHistory = json['statusHistory'];
    return OrderModel(
      id: (json['id'] as String?) ?? '',
      orderNumber: (json['orderNumber'] as String?) ?? '',
      items: rawItems is List
          ? rawItems.whereType<Map<String, dynamic>>().map(OrderItemModel.fromJson).toList()
          : const [],
      pricing: CartPricing.fromJson((json['pricing'] as Map<String, dynamic>?) ?? const {}),
      paymentMethod: (json['paymentMethod'] as String?) ?? 'COD',
      paymentStatus: (json['paymentStatus'] as String?) ?? 'PENDING',
      status: (json['status'] as String?) ?? 'PLACED',
      inventoryState: (json['inventoryState'] as String?) ?? 'NONE',
      cancelReason: (json['cancelReason'] as String?) ?? '',
      statusHistory: rawHistory is List
          ? rawHistory.whereType<Map<String, dynamic>>().map(OrderStatusEntry.fromJson).toList()
          : const [],
      tracking: json['tracking'] is Map<String, dynamic>
          ? DeliveryTrackingInfo.fromJson(json['tracking'] as Map<String, dynamic>)
          : null,
      deliveryOtp: json['deliveryOtp'] as String?,
      reservationExpiresAt: json['reservationExpiresAt'] is String
          ? DateTime.tryParse(json['reservationExpiresAt'] as String)
          : null,
      createdAt: json['createdAt'] is String ? DateTime.tryParse(json['createdAt'] as String) : null,
    );
  }
}

class GatewayPaymentInfo {
  const GatewayPaymentInfo({
    required this.status,
    this.gatewayOrderId,
    required this.amountPaise,
    required this.currency,
    this.razorpayKeyId,
    this.gatewayError,
    this.retryRequired = false,
  });

  final String status;
  final String? gatewayOrderId;
  final int amountPaise;
  final String currency;
  final String? razorpayKeyId;
  final String? gatewayError;
  final bool retryRequired;

  factory GatewayPaymentInfo.fromJson(Map<String, dynamic> json) {
    return GatewayPaymentInfo(
      status: (json['status'] as String?) ?? '',
      gatewayOrderId: json['gatewayOrderId'] as String?,
      amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
      currency: (json['currency'] as String?) ?? 'INR',
      razorpayKeyId: json['razorpayKeyId'] as String?,
      gatewayError: json['gatewayError'] as String?,
      retryRequired: (json['retryRequired'] as bool?) ?? false,
    );
  }
}

class PlaceOrderResult {
  const PlaceOrderResult({required this.order, this.payment});

  final OrderModel order;
  final GatewayPaymentInfo? payment;
}
