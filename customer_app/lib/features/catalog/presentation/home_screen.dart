import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/app_states.dart';
import '../../../shared/widgets/product_card.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../profile/presentation/profile_controller.dart';
import '../domain/catalog_models.dart';
import 'catalog_controller.dart';

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key, required this.onOpenCatalogTab});

  final VoidCallback onOpenCatalogTab;

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  final _searchController = TextEditingController();

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  void _submitSearch(String value) {
    ref.read(catalogControllerProvider.notifier).search(value);
    widget.onOpenCatalogTab();
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final homeAsync = ref.watch(homeFeedProvider);
    final addressesAsync = authState.isAuthenticated ? ref.watch(addressesProvider) : null;

    String locationSubtitle = 'Tap to sign in & set delivery address';
    if (authState.isAuthenticated && addressesAsync != null) {
      locationSubtitle = addressesAsync.when(
        data: (list) {
          if (list.isEmpty) return 'Tap to add a delivery address';
          final def = list.firstWhere((a) => a.isDefault, orElse: () => list.first);
          return '${def.label}: ${def.shortSummary}';
        },
        loading: () => 'Loading saved addresses...',
        error: (_, _) => 'Tap to manage delivery addresses',
      );
    }

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: () {
            if (authState.isAuthenticated) {
              context.push('/addresses');
            } else {
              context.push('/login');
            }
          },
          child: Row(
            children: [
              const CircleAvatar(
                radius: 18,
                backgroundColor: AppColors.primarySoft,
                child: Icon(Icons.location_on, color: AppColors.primary, size: 20),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'FreshBasket Delivery',
                      style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                    ),
                    Text(
                      locationSubtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context)
                          .textTheme
                          .bodySmall
                          ?.copyWith(color: AppColors.textSecondary),
                    ),
                  ],
                ),
              ),
              const Icon(Icons.keyboard_arrow_down, color: AppColors.textSecondary),
            ],
          ),
        ),
        actions: [
          if (!authState.isAuthenticated)
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: TextButton(
                onPressed: () => context.push('/login'),
                child: const Text('Sign In'),
              ),
            ),
        ],
      ),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () async {
          ref.invalidate(homeFeedProvider);
          if (authState.isAuthenticated) {
            ref.invalidate(addressesProvider);
          }
        },
        child: homeAsync.when(
          loading: () => const AppLoadingView(message: 'Loading fresh groceries...'),
          error: (err, _) => AppErrorView(
            message: err.toString(),
            onRetry: () => ref.invalidate(homeFeedProvider),
          ),
          data: (feed) {
            return ListView(
              padding: const EdgeInsets.all(16),
              children: [
                TextField(
                  controller: _searchController,
                  textInputAction: TextInputAction.search,
                  onSubmitted: _submitSearch,
                  decoration: InputDecoration(
                    hintText: 'Search fruits, vegetables, dairy or SKU...',
                    prefixIcon: const Icon(Icons.search),
                    suffixIcon: IconButton(
                      icon: const Icon(Icons.arrow_forward),
                      onPressed: () => _submitSearch(_searchController.text),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                _HeroBannerCard(
                  onExploreTap: () {
                    ref.read(catalogControllerProvider.notifier).clearAllFilters();
                    widget.onOpenCatalogTab();
                  },
                ),
                const SizedBox(height: 22),
                _SectionHeader(
                  title: 'Shop by Category',
                  onSeeAll: () {
                    ref.read(catalogControllerProvider.notifier).clearAllFilters();
                    widget.onOpenCatalogTab();
                  },
                ),
                const SizedBox(height: 12),
                if (feed.categories.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 12),
                    child: Text('No categories available yet.'),
                  )
                else
                  SizedBox(
                    height: 108,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: feed.categories.length,
                      separatorBuilder: (_, _) => const SizedBox(width: 12),
                      itemBuilder: (context, index) {
                        final cat = feed.categories[index];
                        return _CategoryChipCard(
                          category: cat,
                          onTap: () {
                            ref.read(catalogControllerProvider.notifier).selectCategory(cat.id);
                            widget.onOpenCatalogTab();
                          },
                        );
                      },
                    ),
                  ),
                if (feed.featuredProducts.isNotEmpty) ...[
                  const SizedBox(height: 24),
                  _SectionHeader(title: 'Featured Picks', onSeeAll: widget.onOpenCatalogTab),
                  const SizedBox(height: 12),
                  _HorizontalProductRow(products: feed.featuredProducts),
                ],
                if (feed.popularProducts.isNotEmpty) ...[
                  const SizedBox(height: 24),
                  _SectionHeader(title: 'Popular Now', onSeeAll: widget.onOpenCatalogTab),
                  const SizedBox(height: 12),
                  _HorizontalProductRow(products: feed.popularProducts),
                ],
                const SizedBox(height: 24),
                _SectionHeader(title: 'Fresh Arrivals', onSeeAll: widget.onOpenCatalogTab),
                const SizedBox(height: 12),
                if (feed.latestProducts.isEmpty)
                  AppEmptyView(
                    title: 'Catalog is empty',
                    subtitle: 'Products added by the store admin will appear here.',
                    actionLabel: 'Refresh',
                    onAction: () => ref.invalidate(homeFeedProvider),
                  )
                else
                  _HorizontalProductRow(products: feed.latestProducts),
                const SizedBox(height: 24),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _HeroBannerCard extends StatelessWidget {
  const _HeroBannerCard({required this.onExploreTap});

  final VoidCallback onExploreTap;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [AppColors.primaryDark, AppColors.primary],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'FARM TO DOORSTEP',
                  style: TextStyle(
                    color: Color(0xFFBBF7D0),
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 1,
                  ),
                ),
                const SizedBox(height: 6),
                const Text(
                  'Fresh Groceries,\nDelivered Daily',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    height: 1.2,
                  ),
                ),
                const SizedBox(height: 14),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: Colors.white,
                    foregroundColor: AppColors.primaryDark,
                    minimumSize: const Size(120, 40),
                  ),
                  onPressed: onExploreTap,
                  child: const Text('Browse All'),
                ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          const Icon(Icons.local_grocery_store_rounded, color: Colors.white24, size: 78),
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader({required this.title, required this.onSeeAll});

  final String title;
  final VoidCallback onSeeAll;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          title,
          style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
        ),
        TextButton(onPressed: onSeeAll, child: const Text('See All')),
      ],
    );
  }
}

class _CategoryChipCard extends StatelessWidget {
  const _CategoryChipCard({required this.category, required this.onTap});

  final CategoryItem category;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 92,
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Column(
          children: [
            Container(
              height: 64,
              width: 64,
              decoration: BoxDecoration(
                color: AppColors.primarySoft,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: AppColors.border),
              ),
              clipBehavior: Clip.antiAlias,
              child: category.imageUrl.isNotEmpty
                  ? Image.network(
                      category.imageUrl,
                      fit: BoxFit.cover,
                      errorBuilder: (_, _, _) =>
                          const Icon(Icons.category_outlined, color: AppColors.primary),
                    )
                  : const Icon(Icons.category_outlined, color: AppColors.primary),
            ),
            const SizedBox(height: 8),
            Text(
              category.name,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600),
            ),
          ],
        ),
      ),
    );
  }
}

class _HorizontalProductRow extends StatelessWidget {
  const _HorizontalProductRow({required this.products});

  final List<ProductItem> products;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 250,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: products.length,
        separatorBuilder: (_, __) => const SizedBox(width: 12),
        itemBuilder: (context, index) {
          final product = products[index];
          return SizedBox(
            width: 168,
            child: ProductCard(
              product: product,
              onTap: () => context.push('/products/${product.slug}'),
            ),
          );
        },
      ),
    );
  }
}
