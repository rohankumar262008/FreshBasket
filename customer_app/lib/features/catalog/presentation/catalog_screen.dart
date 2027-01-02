import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/app_states.dart';
import '../../../shared/widgets/product_card.dart';
import 'catalog_controller.dart';

class CatalogScreen extends ConsumerStatefulWidget {
  const CatalogScreen({super.key});

  @override
  ConsumerState<CatalogScreen> createState() => _CatalogScreenState();
}

class _CatalogScreenState extends ConsumerState<CatalogScreen> {
  final _searchController = TextEditingController();

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  void _openPriceFilterSheet(BuildContext context) {
    final currentQuery = ref.read(catalogControllerProvider).query;
    final minCtrl = TextEditingController(
      text: currentQuery.minPricePaise != null ? (currentQuery.minPricePaise! ~/ 100).toString() : '',
    );
    final maxCtrl = TextEditingController(
      text: currentQuery.maxPricePaise != null ? (currentQuery.maxPricePaise! ~/ 100).toString() : '',
    );

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) {
        return Padding(
          padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Filter by Price (INR)',
                style: Theme.of(ctx).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: minCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: 'Min (\u20B9)'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: TextField(
                      controller: maxCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: 'Max (\u20B9)'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () {
                        ref.read(catalogControllerProvider.notifier).setPriceRange();
                        Navigator.pop(ctx);
                      },
                      child: const Text('Clear Price'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FilledButton(
                      onPressed: () {
                        final minRupees = int.tryParse(minCtrl.text.trim());
                        final maxRupees = int.tryParse(maxCtrl.text.trim());
                        ref.read(catalogControllerProvider.notifier).setPriceRange(
                              minPaise: minRupees != null && minRupees >= 0 ? minRupees * 100 : null,
                              maxPaise: maxRupees != null && maxRupees >= 0 ? maxRupees * 100 : null,
                            );
                        Navigator.pop(ctx);
                      },
                      child: const Text('Apply'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(catalogControllerProvider);
    final categoriesAsync = ref.watch(categoriesProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Grocery Catalog', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          PopupMenuButton<String>(
            icon: const Icon(Icons.sort),
            tooltip: 'Sort products',
            onSelected: (sort) => ref.read(catalogControllerProvider.notifier).setSort(sort),
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'newest', child: Text('Newest First')),
              PopupMenuItem(value: 'price_asc', child: Text('Price: Low to High')),
              PopupMenuItem(value: 'price_desc', child: Text('Price: High to Low')),
              PopupMenuItem(value: 'popular', child: Text('Most Popular')),
            ],
          ),
          IconButton(
            icon: const Icon(Icons.tune),
            tooltip: 'Price filter',
            onPressed: () => _openPriceFilterSheet(context),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: TextField(
              controller: _searchController,
              textInputAction: TextInputAction.search,
              onSubmitted: (val) => ref.read(catalogControllerProvider.notifier).search(val),
              decoration: InputDecoration(
                hintText: 'Search by product name or SKU...',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: IconButton(
                  icon: const Icon(Icons.clear),
                  onPressed: () {
                    _searchController.clear();
                    ref.read(catalogControllerProvider.notifier).search('');
                  },
                ),
              ),
            ),
          ),
          SizedBox(
            height: 46,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: [
                FilterChip(
                  label: const Text('In Stock Only'),
                  selected: state.query.availableOnly == true,
                  onSelected: (val) =>
                      ref.read(catalogControllerProvider.notifier).setAvailableOnly(val),
                ),
                const SizedBox(width: 8),
                ChoiceChip(
                  label: const Text('All Categories'),
                  selected: state.query.categoryId == null,
                  onSelected: (_) =>
                      ref.read(catalogControllerProvider.notifier).selectCategory(null),
                ),
                ...categoriesAsync.maybeWhen(
                  data: (cats) => cats.map(
                    (cat) => Padding(
                      padding: const EdgeInsets.only(left: 8),
                      child: ChoiceChip(
                        avatar: ClipRRect(
                          borderRadius: BorderRadius.circular(6),
                          child: cat.imageUrl.isNotEmpty
                              ? Image.network(
                                  cat.imageUrl,
                                  width: 22,
                                  height: 22,
                                  fit: BoxFit.cover,
                                  errorBuilder: (_, _, _) => const Icon(
                                    Icons.category_outlined,
                                    size: 16,
                                    color: AppColors.primary,
                                  ),
                                )
                              : const Icon(
                                  Icons.category_outlined,
                                  size: 16,
                                  color: AppColors.primary,
                                ),
                        ),
                        label: Text(cat.name),
                        selected: state.query.categoryId == cat.id,
                        onSelected: (_) =>
                            ref.read(catalogControllerProvider.notifier).selectCategory(cat.id),
                      ),
                    ),
                  ),
                  orElse: () => const [],
                ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          Expanded(
            child: Builder(
              builder: (context) {
                if (state.isLoading) {
                  return const AppLoadingView(message: 'Loading products...');
                }
                if (state.errorMessage != null && state.products.isEmpty) {
                  return AppErrorView(
                    message: state.errorMessage!,
                    onRetry: () => ref.read(catalogControllerProvider.notifier).fetchProducts(reset: true),
                  );
                }
                if (state.products.isEmpty) {
                  return AppEmptyView(
                    title: 'No matching products',
                    subtitle: 'Try clearing your search or price filters.',
                    actionLabel: 'Reset Filters',
                    onAction: () {
                      _searchController.clear();
                      ref.read(catalogControllerProvider.notifier).clearAllFilters();
                    },
                  );
                }

                final width = MediaQuery.sizeOf(context).width;
                final crossAxisCount = width >= 900 ? 4 : (width >= 600 ? 3 : 2);

                return RefreshIndicator(
                  color: AppColors.primary,
                  onRefresh: () =>
                      ref.read(catalogControllerProvider.notifier).fetchProducts(reset: true),
                  child: CustomScrollView(
                    slivers: [
                      SliverPadding(
                        padding: const EdgeInsets.all(16),
                        sliver: SliverGrid(
                          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                            crossAxisCount: crossAxisCount,
                            mainAxisSpacing: 12,
                            crossAxisSpacing: 12,
                            childAspectRatio: 0.72,
                          ),
                          delegate: SliverChildBuilderDelegate(
                            (context, index) {
                              final product = state.products[index];
                              return ProductCard(
                                product: product,
                                onTap: () => context.push('/products/${product.slug}'),
                              );
                            },
                            childCount: state.products.length,
                          ),
                        ),
                      ),
                      if (state.hasMore)
                        SliverToBoxAdapter(
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                            child: OutlinedButton(
                              onPressed: state.isLoadingMore
                                  ? null
                                  : () => ref.read(catalogControllerProvider.notifier).loadMore(),
                              child: state.isLoadingMore
                                  ? const SizedBox(
                                      height: 18,
                                      width: 18,
                                      child: CircularProgressIndicator(strokeWidth: 2),
                                    )
                                  : const Text('Load More Products'),
                            ),
                          ),
                        ),
                    ],
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
