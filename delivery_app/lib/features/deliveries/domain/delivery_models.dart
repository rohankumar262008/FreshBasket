class DeliveryOrderItem {
  const DeliveryOrderItem({
    required this.name,
    required this.quantity,
    required this.unitLabel,
    required this.lineTotalPaise,
  });

  final String name;
  final int quantity;
  final String unitLabel;
  final int lineTotalPaise;

  factory DeliveryOrderItem.fromJson(Map<String, dynamic> json) {
    return DeliveryOrderItem(
      name: (json['nameSnapshot'] ?? json['name'] ?? '').toString(),
      quantity: (json['quantity'] as num?)?.toInt() ?? 1,
      unitLabel: (json['unitSnapshot'] ?? '').toString(),
      lineTotalPaise: (json['lineTotalPaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class DeliveryAddress {
  const DeliveryAddress({
    required this.recipientName,
    required this.phone,
    required this.line1,
    required this.line2,
    required this.city,
    required this.state,
    required this.postalCode,
    this.lat,
    this.lng,
  });

  final String recipientName;
  final String phone;
  final String line1;
  final String line2;
  final String city;
  final String state;
  final String postalCode;
  final double? lat;
  final double? lng;

  String get formatted => [
        line1,
        if (line2.isNotEmpty) line2,
        '$city, $state $postalCode',
      ].join(', ');

  factory DeliveryAddress.fromJson(Map<String, dynamic> json) {
    final loc = json['location'] as Map<String, dynamic>?;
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
    return DeliveryAddress(
      recipientName: (json['recipientName'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      line1: (json['line1'] ?? '').toString(),
      line2: (json['line2'] ?? '').toString(),
      city: (json['city'] ?? '').toString(),
      state: (json['state'] ?? '').toString(),
      postalCode: (json['postalCode'] ?? '').toString(),
      lat: lat,
      lng: lng,
    );
  }
}

class DeliveryOrderModel {
  const DeliveryOrderModel({
    required this.id,
    required this.orderNumber,
    required this.status,
    required this.assignmentStatus,
    required this.paymentMethod,
    required this.paymentStatus,
    required this.codAmountToCollectPaise,
    required this.deliveryFeePayoutPaise,
    required this.totalAmountPaise,
    required this.address,
    required this.deliveryInstructions,
    required this.items,
    this.deliveredAt,
    this.createdAt,
  });

  final String id;
  final String orderNumber;
  final String status;
  final String assignmentStatus;
  final String paymentMethod;
  final String paymentStatus;
  final int codAmountToCollectPaise;
  final int deliveryFeePayoutPaise;
  final int totalAmountPaise;
  final DeliveryAddress address;
  final String deliveryInstructions;
  final List<DeliveryOrderItem> items;
  final DateTime? deliveredAt;
  final DateTime? createdAt;

  bool get isPendingAcceptance =>
      status == 'ASSIGNED' && assignmentStatus == 'PENDING_ACCEPTANCE';

  factory DeliveryOrderModel.fromJson(Map<String, dynamic> json) {
    final pricing = json['pricing'] as Map<String, dynamic>? ?? {};
    final itemsJson = json['items'] as List? ?? [];
    return DeliveryOrderModel(
      id: (json['id'] ?? '').toString(),
      orderNumber: (json['orderNumber'] ?? '').toString(),
      status: (json['status'] ?? '').toString(),
      assignmentStatus: (json['assignmentStatus'] ?? '').toString(),
      paymentMethod: (json['paymentMethod'] ?? 'COD').toString(),
      paymentStatus: (json['paymentStatus'] ?? 'PENDING').toString(),
      codAmountToCollectPaise:
          (json['codAmountToCollectPaise'] as num?)?.toInt() ?? 0,
      deliveryFeePayoutPaise:
          (json['deliveryFeePayoutPaise'] as num?)?.toInt() ?? 0,
      totalAmountPaise: (pricing['totalAmountPaise'] as num?)?.toInt() ?? 0,
      address: DeliveryAddress.fromJson(
        json['shippingAddress'] as Map<String, dynamic>? ?? {},
      ),
      deliveryInstructions: (json['deliveryInstructions'] ?? '').toString(),
      items: itemsJson
          .whereType<Map<String, dynamic>>()
          .map(DeliveryOrderItem.fromJson)
          .toList(),
      deliveredAt: json['deliveredAt'] != null
          ? DateTime.tryParse(json['deliveredAt'].toString())
          : null,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'].toString())
          : null,
    );
  }
}

class DeliveryPayoutRecord {
  const DeliveryPayoutRecord({
    required this.id,
    required this.amountPaise,
    required this.payoutRef,
    required this.method,
    this.paidAt,
  });

  final String id;
  final int amountPaise;
  final String payoutRef;
  final String method;
  final DateTime? paidAt;

  factory DeliveryPayoutRecord.fromJson(Map<String, dynamic> json) {
    return DeliveryPayoutRecord(
      id: (json['id'] ?? '').toString(),
      amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
      payoutRef: (json['payoutRef'] ?? '').toString(),
      method: (json['method'] ?? 'BANK_TRANSFER').toString(),
      paidAt: json['paidAt'] != null
          ? DateTime.tryParse(json['paidAt'].toString())
          : null,
    );
  }
}

class DeliveryEarningsSummary {
  const DeliveryEarningsSummary({
    required this.earningsTotalPaise,
    required this.pendingPayoutPaise,
    required this.paidOutTotalPaise,
    required this.codCashCollectedPaise,
    required this.codCashDepositedPaise,
    required this.codPendingDepositPaise,
    required this.completedDeliveries,
    required this.todayPaise,
    required this.weekPaise,
    required this.monthPaise,
    required this.recentPayouts,
  });

  final int earningsTotalPaise;
  final int pendingPayoutPaise;
  final int paidOutTotalPaise;
  final int codCashCollectedPaise;
  final int codCashDepositedPaise;
  final int codPendingDepositPaise;
  final int completedDeliveries;
  final int todayPaise;
  final int weekPaise;
  final int monthPaise;
  final List<DeliveryPayoutRecord> recentPayouts;

  factory DeliveryEarningsSummary.fromJson(Map<String, dynamic> json) {
    final payoutsJson = json['recentPayouts'] as List? ?? [];
    return DeliveryEarningsSummary(
      earningsTotalPaise: (json['earningsTotalPaise'] as num?)?.toInt() ?? 0,
      pendingPayoutPaise: (json['pendingPayoutPaise'] as num?)?.toInt() ?? 0,
      paidOutTotalPaise: (json['paidOutTotalPaise'] as num?)?.toInt() ?? 0,
      codCashCollectedPaise:
          (json['codCashCollectedPaise'] as num?)?.toInt() ?? 0,
      codCashDepositedPaise:
          (json['codCashDepositedPaise'] as num?)?.toInt() ?? 0,
      codPendingDepositPaise:
          (json['codPendingDepositPaise'] as num?)?.toInt() ?? 0,
      completedDeliveries: (json['completedDeliveries'] as num?)?.toInt() ?? 0,
      todayPaise: (json['todayPaise'] as num?)?.toInt() ?? 0,
      weekPaise: (json['weekPaise'] as num?)?.toInt() ?? 0,
      monthPaise: (json['monthPaise'] as num?)?.toInt() ?? 0,
      recentPayouts: payoutsJson
          .whereType<Map<String, dynamic>>()
          .map(DeliveryPayoutRecord.fromJson)
          .toList(),
    );
  }
}
