import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../domain/catalog_models.dart';

final catalogRepositoryProvider = Provider<CatalogRepository>((ref) {
  return CatalogRepository(client: ref.watch(apiClientProvider));
});

class ProductQuery {
  const ProductQuery({
    this.q,
    this.categoryId,
    this.subcategoryId,
    this.categorySlug,
    this.minPricePaise,
    this.maxPricePaise,
    this.availableOnly,
    this.featured,
    this.isPopular,
    this.isBestSeller,
    this.isRecommended,
    this.sort = 'newest',
    this.page = 1,
    this.limit = 20,
  });

  final String? q;
  final String? categoryId;
  final String? subcategoryId;
  final String? categorySlug;
  final int? minPricePaise;
  final int? maxPricePaise;
  final bool? availableOnly;
  final bool? featured;
  final bool? isPopular;
  final bool? isBestSeller;
  final bool? isRecommended;
  final String sort;
  final int page;
  final int limit;

  Map<String, dynamic> toQueryParameters() {
    return {
      if (q != null && q!.trim().isNotEmpty) 'q': q!.trim(),
      if (categoryId != null && categoryId!.isNotEmpty) 'categoryId': categoryId,
      if (subcategoryId != null && subcategoryId!.isNotEmpty) 'subcategoryId': subcategoryId,
      if (categorySlug != null && categorySlug!.isNotEmpty) 'categorySlug': categorySlug,
      if (minPricePaise != null) 'minPricePaise': minPricePaise,
      if (maxPricePaise != null) 'maxPricePaise': maxPricePaise,
      if (availableOnly != null) 'available': availableOnly.toString(),
      if (featured != null) 'featured': featured.toString(),
      if (isPopular != null) 'isPopular': isPopular.toString(),
      if (isBestSeller != null) 'isBestSeller': isBestSeller.toString(),
      if (isRecommended != null) 'isRecommended': isRecommended.toString(),
      'sort': sort,
      'page': page,
      'limit': limit,
    };
  }

  ProductQuery copyWith({
    String? q,
    String? categoryId,
    bool clearCategory = false,
    int? minPricePaise,
    int? maxPricePaise,
    bool clearPrice = false,
    bool? availableOnly,
    bool clearAvailable = false,
    bool? featured,
    String? sort,
    int? page,
    int? limit,
  }) {
    return ProductQuery(
      q: q ?? this.q,
      categoryId: clearCategory ? null : (categoryId ?? this.categoryId),
      subcategoryId: clearCategory ? null : subcategoryId,
      categorySlug: clearCategory ? null : categorySlug,
      minPricePaise: clearPrice ? null : (minPricePaise ?? this.minPricePaise),
      maxPricePaise: clearPrice ? null : (maxPricePaise ?? this.maxPricePaise),
      availableOnly: clearAvailable ? null : (availableOnly ?? this.availableOnly),
      featured: featured ?? this.featured,
      isPopular: isPopular,
      isBestSeller: isBestSeller,
      isRecommended: isRecommended,
      sort: sort ?? this.sort,
      page: page ?? this.page,
      limit: limit ?? this.limit,
    );
  }
}

class CatalogRepository {
  CatalogRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<List<CategoryItem>> getCategories({String? parentId}) async {
    try {
      final res = await _client.dio.get(
        ApiEndpoints.categories,
        queryParameters: parentId != null ? {'parentId': parentId} : null,
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      final list = (data['categories'] as List?) ?? const [];
      return list.whereType<Map<String, dynamic>>().map(CategoryItem.fromJson).toList();
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CategoryItem> getCategoryDetail(String idOrSlug) async {
    try {
      final res = await _client.dio.get(ApiEndpoints.categoryByIdOrSlug(idOrSlug));
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CategoryItem.fromJson((data['category'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<PaginatedProducts> getProducts([ProductQuery query = const ProductQuery()]) async {
    try {
      final res = await _client.dio.get(
        ApiEndpoints.products,
        queryParameters: query.toQueryParameters(),
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      final metaJson = (res.data?['meta'] as Map<String, dynamic>?) ?? const {};
      final list = (data['products'] as List?) ?? const [];
      return PaginatedProducts(
        products: list.whereType<Map<String, dynamic>>().map(ProductItem.fromJson).toList(),
        meta: PaginationMeta.fromJson(metaJson),
      );
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<ProductItem> getProductDetail(String idOrSlug) async {
    try {
      final res = await _client.dio.get(ApiEndpoints.productByIdOrSlug(idOrSlug));
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return ProductItem.fromJson((data['product'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }
}
