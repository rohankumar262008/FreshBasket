import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../data/catalog_repository.dart';
import '../domain/catalog_models.dart';

class HomeFeedData {
  const HomeFeedData({
    required this.categories,
    required this.featuredProducts,
    required this.popularProducts,
    required this.latestProducts,
  });

  final List<CategoryItem> categories;
  final List<ProductItem> featuredProducts;
  final List<ProductItem> popularProducts;
  final List<ProductItem> latestProducts;
}

final categoriesProvider = FutureProvider<List<CategoryItem>>((ref) async {
  return ref.watch(catalogRepositoryProvider).getCategories(parentId: 'null');
});

final homeFeedProvider = FutureProvider<HomeFeedData>((ref) async {
  final repo = ref.watch(catalogRepositoryProvider);
  final results = await Future.wait([
    repo.getCategories(parentId: 'null'),
    repo.getProducts(const ProductQuery(featured: true, availableOnly: true, limit: 10)),
    repo.getProducts(const ProductQuery(sort: 'popular', availableOnly: true, limit: 10)),
    repo.getProducts(const ProductQuery(sort: 'newest', limit: 10)),
  ]);

  return HomeFeedData(
    categories: results[0] as List<CategoryItem>,
    featuredProducts: (results[1] as PaginatedProducts).products,
    popularProducts: (results[2] as PaginatedProducts).products,
    latestProducts: (results[3] as PaginatedProducts).products,
  );
});

final productDetailProvider = FutureProvider.family<ProductItem, String>((ref, idOrSlug) async {
  return ref.watch(catalogRepositoryProvider).getProductDetail(idOrSlug);
});

class CatalogState {
  const CatalogState({
    this.query = const ProductQuery(),
    this.products = const [],
    this.meta,
    this.isLoading = false,
    this.isLoadingMore = false,
    this.errorMessage,
  });

  final ProductQuery query;
  final List<ProductItem> products;
  final PaginationMeta? meta;
  final bool isLoading;
  final bool isLoadingMore;
  final String? errorMessage;

  bool get hasMore => meta?.hasMore ?? false;

  CatalogState copyWith({
    ProductQuery? query,
    List<ProductItem>? products,
    PaginationMeta? meta,
    bool? isLoading,
    bool? isLoadingMore,
    String? errorMessage,
    bool clearError = false,
  }) {
    return CatalogState(
      query: query ?? this.query,
      products: products ?? this.products,
      meta: meta ?? this.meta,
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

final catalogControllerProvider = NotifierProvider<CatalogController, CatalogState>(
  CatalogController.new,
);

class CatalogController extends Notifier<CatalogState> {
  @override
  CatalogState build() {
    Future.microtask(() => fetchProducts(reset: true));
    return const CatalogState(isLoading: true);
  }

  Future<void> fetchProducts({bool reset = true}) async {
    final targetQuery = reset ? state.query.copyWith(page: 1) : state.query;

    state = state.copyWith(
      query: targetQuery,
      isLoading: reset,
      isLoadingMore: !reset,
      clearError: true,
    );

    try {
      final result = await ref.read(catalogRepositoryProvider).getProducts(targetQuery);
      state = state.copyWith(
        products: reset ? result.products : [...state.products, ...result.products],
        meta: result.meta,
        isLoading: false,
        isLoadingMore: false,
      );
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        isLoadingMore: false,
        errorMessage: e.toString(),
      );
    }
  }

  Future<void> search(String searchText) async {
    state = state.copyWith(query: state.query.copyWith(q: searchText, page: 1));
    await fetchProducts(reset: true);
  }

  Future<void> selectCategory(String? categoryId) async {
    final nextQuery = categoryId == null
        ? state.query.copyWith(clearCategory: true, page: 1)
        : state.query.copyWith(categoryId: categoryId, page: 1);
    state = state.copyWith(query: nextQuery);
    await fetchProducts(reset: true);
  }

  Future<void> setAvailableOnly(bool availableOnly) async {
    final nextQuery = availableOnly
        ? state.query.copyWith(availableOnly: true, page: 1)
        : state.query.copyWith(clearAvailable: true, page: 1);
    state = state.copyWith(query: nextQuery);
    await fetchProducts(reset: true);
  }

  Future<void> setPriceRange({int? minPaise, int? maxPaise}) async {
    final nextQuery = (minPaise == null && maxPaise == null)
        ? state.query.copyWith(clearPrice: true, page: 1)
        : state.query.copyWith(minPricePaise: minPaise, maxPricePaise: maxPaise, page: 1);
    state = state.copyWith(query: nextQuery);
    await fetchProducts(reset: true);
  }

  Future<void> setSort(String sort) async {
    state = state.copyWith(query: state.query.copyWith(sort: sort, page: 1));
    await fetchProducts(reset: true);
  }

  Future<void> clearAllFilters() async {
    state = state.copyWith(query: const ProductQuery());
    await fetchProducts(reset: true);
  }

  Future<void> loadMore() async {
    if (state.isLoading || state.isLoadingMore || !state.hasMore) return;
    final nextPage = (state.meta?.page ?? 1) + 1;
    state = state.copyWith(query: state.query.copyWith(page: nextPage));
    await fetchProducts(reset: false);
  }
}
