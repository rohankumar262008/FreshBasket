class CategoryItem {
  const CategoryItem({
    required this.id,
    required this.name,
    required this.slug,
    required this.description,
    required this.imageUrl,
    this.parentId,
    required this.displayOrder,
    this.subcategories = const [],
  });

  final String id;
  final String name;
  final String slug;
  final String description;
  final String imageUrl;
  final String? parentId;
  final int displayOrder;
  final List<CategoryItem> subcategories;

  factory CategoryItem.fromJson(Map<String, dynamic> json) {
    final imageObj = json['image'];
    final subRaw = json['subcategories'];
    return CategoryItem(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      slug: (json['slug'] as String?) ?? '',
      description: (json['description'] as String?) ?? '',
      imageUrl: imageObj is Map<String, dynamic> ? ((imageObj['url'] as String?) ?? '') : '',
      parentId: json['parentId'] as String?,
      displayOrder: (json['displayOrder'] as num?)?.toInt() ?? 0,
      subcategories: subRaw is List
          ? subRaw
              .whereType<Map<String, dynamic>>()
              .map(CategoryItem.fromJson)
              .toList()
          : const [],
    );
  }
}

class ProductImage {
  const ProductImage({required this.url, this.alt = ''});

  final String url;
  final String alt;

  factory ProductImage.fromJson(Map<String, dynamic> json) {
    return ProductImage(
      url: (json['url'] as String?) ?? '',
      alt: (json['alt'] as String?) ?? '',
    );
  }
}

class ProductItem {
  const ProductItem({
    required this.id,
    required this.name,
    required this.slug,
    required this.description,
    required this.sku,
    required this.categoryId,
    this.subcategoryId,
    required this.images,
    required this.unitType,
    required this.unitValue,
    required this.sellingPricePaise,
    this.mrpPaise,
    required this.discountPaise,
    required this.discountPercent,
    required this.availableStock,
    required this.inStock,
    required this.isAvailable,
    required this.isFeatured,
    required this.isPopular,
    required this.isBestSeller,
    required this.isRecommended,
  });

  final String id;
  final String name;
  final String slug;
  final String description;
  final String sku;
  final String? categoryId;
  final String? subcategoryId;
  final List<ProductImage> images;
  final String unitType;
  final num unitValue;
  final int sellingPricePaise;
  final int? mrpPaise;
  final int discountPaise;
  final int discountPercent;
  final int availableStock;
  final bool inStock;
  final bool isAvailable;
  final bool isFeatured;
  final bool isPopular;
  final bool isBestSeller;
  final bool isRecommended;

  String get unitLabel {
    final val = unitValue % 1 == 0 ? unitValue.toInt().toString() : unitValue.toString();
    return '$val $unitType';
  }

  String? get primaryImageUrl => images.isNotEmpty && images.first.url.isNotEmpty ? images.first.url : null;

  factory ProductItem.fromJson(Map<String, dynamic> json) {
    final rawImages = json['images'];
    return ProductItem(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      slug: (json['slug'] as String?) ?? '',
      description: (json['description'] as String?) ?? '',
      sku: (json['sku'] as String?) ?? '',
      categoryId: json['categoryId'] as String?,
      subcategoryId: json['subcategoryId'] as String?,
      images: rawImages is List
          ? rawImages.whereType<Map<String, dynamic>>().map(ProductImage.fromJson).toList()
          : const [],
      unitType: (json['unitType'] as String?) ?? 'piece',
      unitValue: (json['unitValue'] as num?) ?? 1,
      sellingPricePaise: (json['sellingPricePaise'] as num?)?.toInt() ?? 0,
      mrpPaise: (json['mrpPaise'] as num?)?.toInt(),
      discountPaise: (json['discountPaise'] as num?)?.toInt() ?? 0,
      discountPercent: (json['discountPercent'] as num?)?.toInt() ?? 0,
      availableStock: (json['availableStock'] as num?)?.toInt() ?? 0,
      inStock: (json['inStock'] as bool?) ?? false,
      isAvailable: (json['isAvailable'] as bool?) ?? false,
      isFeatured: (json['isFeatured'] as bool?) ?? false,
      isPopular: (json['isPopular'] as bool?) ?? false,
      isBestSeller: (json['isBestSeller'] as bool?) ?? false,
      isRecommended: (json['isRecommended'] as bool?) ?? false,
    );
  }
}

class PaginationMeta {
  const PaginationMeta({
    required this.page,
    required this.limit,
    required this.total,
    required this.totalPages,
  });

  final int page;
  final int limit;
  final int total;
  final int totalPages;

  bool get hasMore => page < totalPages;

  factory PaginationMeta.fromJson(Map<String, dynamic> json) {
    return PaginationMeta(
      page: (json['page'] as num?)?.toInt() ?? 1,
      limit: (json['limit'] as num?)?.toInt() ?? 20,
      total: (json['total'] as num?)?.toInt() ?? 0,
      totalPages: (json['totalPages'] as num?)?.toInt() ?? 0,
    );
  }
}

class PaginatedProducts {
  const PaginatedProducts({required this.products, required this.meta});

  final List<ProductItem> products;
  final PaginationMeta meta;
}
