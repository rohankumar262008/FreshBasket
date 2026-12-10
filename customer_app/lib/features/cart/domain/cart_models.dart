class CartPricing {
  const CartPricing({
    required this.subtotalPaise,
    required this.discountPaise,
    required this.discountedSubtotalPaise,
    required this.deliveryFeePaise,
    required this.deliveryTaxPaise,
    required this.itemTaxPaise,
    required this.taxPaise,
    required this.totalAmountPaise,
  });

  const CartPricing.empty()
      : subtotalPaise = 0,
        discountPaise = 0,
        discountedSubtotalPaise = 0,
        deliveryFeePaise = 0,
        deliveryTaxPaise = 0,
        itemTaxPaise = 0,
        taxPaise = 0,
        totalAmountPaise = 0;

  final int subtotalPaise;
  final int discountPaise;
  final int discountedSubtotalPaise;
  final int deliveryFeePaise;
  final int deliveryTaxPaise;
  final int itemTaxPaise;
  final int taxPaise;
  final int totalAmountPaise;

  factory CartPricing.fromJson(Map<String, dynamic> json) {
    return CartPricing(
      subtotalPaise: (json['subtotalPaise'] as num?)?.toInt() ?? 0,
      discountPaise: (json['discountPaise'] as num?)?.toInt() ?? 0,
      discountedSubtotalPaise: (json['discountedSubtotalPaise'] as num?)?.toInt() ?? 0,
      deliveryFeePaise: (json['deliveryFeePaise'] as num?)?.toInt() ?? 0,
      deliveryTaxPaise: (json['deliveryTaxPaise'] as num?)?.toInt() ?? 0,
      itemTaxPaise: (json['itemTaxPaise'] as num?)?.toInt() ?? 0,
      taxPaise: (json['taxPaise'] as num?)?.toInt() ?? 0,
      totalAmountPaise: (json['totalAmountPaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class CartItemModel {
  const CartItemModel({
    required this.productId,
    required this.name,
    required this.slug,
    required this.sku,
    required this.imageUrl,
    required this.unitType,
    required this.unitValue,
    required this.unitPricePaise,
    required this.gstRateBps,
    required this.quantity,
    required this.availableStock,
    required this.inStock,
    required this.lineTotalPaise,
    required this.taxPaise,
  });

  final String productId;
  final String name;
  final String slug;
  final String sku;
  final String imageUrl;
  final String unitType;
  final num unitValue;
  final int unitPricePaise;
  final int gstRateBps;
  final int quantity;
  final int availableStock;
  final bool inStock;
  final int lineTotalPaise;
  final int taxPaise;

  String get unitLabel {
    final val = unitValue % 1 == 0 ? unitValue.toInt().toString() : unitValue.toString();
    return '$val $unitType';
  }

  factory CartItemModel.fromJson(Map<String, dynamic> json) {
    return CartItemModel(
      productId: (json['productId'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      slug: (json['slug'] as String?) ?? '',
      sku: (json['sku'] as String?) ?? '',
      imageUrl: (json['imageUrl'] as String?) ?? '',
      unitType: (json['unitType'] as String?) ?? 'piece',
      unitValue: (json['unitValue'] as num?) ?? 1,
      unitPricePaise: (json['unitPricePaise'] as num?)?.toInt() ?? 0,
      gstRateBps: (json['gstRateBps'] as num?)?.toInt() ?? 0,
      quantity: (json['quantity'] as num?)?.toInt() ?? 1,
      availableStock: (json['availableStock'] as num?)?.toInt() ?? 0,
      inStock: (json['inStock'] as bool?) ?? true,
      lineTotalPaise: (json['lineTotalPaise'] as num?)?.toInt() ?? 0,
      taxPaise: (json['taxPaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class CartModel {
  const CartModel({
    this.items = const [],
    this.couponCode,
    this.couponError,
    this.pricing = const CartPricing.empty(),
  });

  final List<CartItemModel> items;
  final String? couponCode;
  final String? couponError;
  final CartPricing pricing;

  int get totalQuantity => items.fold(0, (acc, i) => acc + i.quantity);

  factory CartModel.fromJson(Map<String, dynamic> json) {
    final rawItems = json['items'];
    return CartModel(
      items: rawItems is List
          ? rawItems.whereType<Map<String, dynamic>>().map(CartItemModel.fromJson).toList()
          : const [],
      couponCode: json['couponCode'] as String?,
      couponError: json['couponError'] as String?,
      pricing: CartPricing.fromJson((json['pricing'] as Map<String, dynamic>?) ?? const {}),
    );
  }
}

class CouponOption {
  const CouponOption({
    required this.id,
    required this.code,
    required this.description,
    required this.discountType,
    required this.discountValue,
    required this.minOrderAmountPaise,
    this.maxDiscountAmountPaise,
  });

  final String id;
  final String code;
  final String description;
  final String discountType;
  final int discountValue;
  final int minOrderAmountPaise;
  final int? maxDiscountAmountPaise;

  factory CouponOption.fromJson(Map<String, dynamic> json) {
    return CouponOption(
      id: (json['id'] as String?) ?? '',
      code: (json['code'] as String?) ?? '',
      description: (json['description'] as String?) ?? '',
      discountType: (json['discountType'] as String?) ?? 'FLAT',
      discountValue: (json['discountValue'] as num?)?.toInt() ?? 0,
      minOrderAmountPaise: (json['minOrderAmountPaise'] as num?)?.toInt() ?? 0,
      maxDiscountAmountPaise: (json['maxDiscountAmountPaise'] as num?)?.toInt(),
    );
  }
}
