class DeliveryPartnerModel {
  const DeliveryPartnerModel({
    required this.id,
    required this.name,
    required this.phone,
    required this.vehicleType,
    required this.vehicleNumber,
    required this.isAvailable,
    required this.isVerified,
    required this.isActive,
    required this.maxActiveDeliveries,
    required this.activeDeliveriesCount,
    required this.completedDeliveries,
    required this.earningsTotalPaise,
    required this.pendingPayoutPaise,
    required this.paidOutTotalPaise,
    required this.codCashCollectedPaise,
    required this.codCashDepositedPaise,
    required this.codPendingDepositPaise,
  });

  final String id;
  final String name;
  final String phone;
  final String vehicleType;
  final String vehicleNumber;
  final bool isAvailable;
  final bool isVerified;
  final bool isActive;
  final int maxActiveDeliveries;
  final int activeDeliveriesCount;
  final int completedDeliveries;
  final int earningsTotalPaise;
  final int pendingPayoutPaise;
  final int paidOutTotalPaise;
  final int codCashCollectedPaise;
  final int codCashDepositedPaise;
  final int codPendingDepositPaise;

  factory DeliveryPartnerModel.fromJson(Map<String, dynamic> json) {
    return DeliveryPartnerModel(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      vehicleType: (json['vehicleType'] ?? 'BIKE').toString(),
      vehicleNumber: (json['vehicleNumber'] ?? '').toString(),
      isAvailable: json['isAvailable'] == true,
      isVerified: json['isVerified'] == true,
      isActive: json['isActive'] != false,
      maxActiveDeliveries: (json['maxActiveDeliveries'] as num?)?.toInt() ?? 3,
      activeDeliveriesCount: (json['activeDeliveriesCount'] as num?)?.toInt() ?? 0,
      completedDeliveries: (json['completedDeliveries'] as num?)?.toInt() ?? 0,
      earningsTotalPaise: (json['earningsTotalPaise'] as num?)?.toInt() ?? 0,
      pendingPayoutPaise: (json['pendingPayoutPaise'] as num?)?.toInt() ?? 0,
      paidOutTotalPaise: (json['paidOutTotalPaise'] as num?)?.toInt() ?? 0,
      codCashCollectedPaise: (json['codCashCollectedPaise'] as num?)?.toInt() ?? 0,
      codCashDepositedPaise: (json['codCashDepositedPaise'] as num?)?.toInt() ?? 0,
      codPendingDepositPaise: (json['codPendingDepositPaise'] as num?)?.toInt() ?? 0,
    );
  }
}
