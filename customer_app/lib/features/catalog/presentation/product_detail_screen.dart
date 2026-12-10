import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/money_formatter.dart';
import '../../../shared/widgets/app_states.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../cart/presentation/cart_controller.dart';
import 'catalog_controller.dart';

class ProductDetailScreen extends ConsumerStatefulWidget {
  const ProductDetailScreen({super.key, required this.idOrSlug});

  final String idOrSlug;

  @override
  ConsumerState<ProductDetailScreen> createState() => _ProductDetailScreenState();
}

class _ProductDetailScreenState extends ConsumerState<ProductDetailScreen> {
  int _imageIndex = 0;

  @override
  Widget build(BuildContext context) {
    final productAsync = ref.watch(productDetailProvider(widget.idOrSlug));

    return Scaffold(
      appBar: AppBar(title: const Text('Product Details')),
      body: productAsync.when(
        loading: () => const AppLoadingView(message: 'Loading product details...'),
        error: (err, _) => AppErrorView(
          message: err.toString(),
          onRetry: () => ref.invalidate(productDetailProvider(widget.idOrSlug)),
        ),
        data: (product) {
          final hasDiscount = product.discountPercent > 0 && product.mrpPaise != null;

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              AspectRatio(
                aspectRatio: 1.25,
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(20),
                  child: Container(
                    color: AppColors.primarySoft,
                    child: product.images.isEmpty
                        ? const Center(
                            child: Icon(Icons.eco_outlined, size: 72, color: AppColors.primary),
                          )
                        : Stack(
                            children: [
                              PageView.builder(
                                itemCount: product.images.length,
                                onPageChanged: (i) => setState(() => _imageIndex = i),
                                itemBuilder: (context, index) {
                                  return Image.network(
                                    product.images[index].url,
                                    fit: BoxFit.cover,
                                    errorBuilder: (_, _, _) => const Center(
                                      child: Icon(Icons.broken_image_outlined, size: 48),
                                    ),
                                  );
                                },
                              ),
                              if (product.images.length > 1)
                                Positioned(
                                  bottom: 12,
                                  left: 0,
                                  right: 0,
                                  child: Row(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: List.generate(
                                      product.images.length,
                                      (i) => Container(
                                        margin: const EdgeInsets.symmetric(horizontal: 4),
                                        width: _imageIndex == i ? 18 : 8,
                                        height: 8,
                                        decoration: BoxDecoration(
                                          color: _imageIndex == i
                                              ? AppColors.primary
                                              : Colors.white70,
                                          borderRadius: BorderRadius.circular(4),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                  ),
                ),
              ),
              const SizedBox(height: 20),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  Chip(label: Text(product.unitLabel)),
                  Chip(label: Text('SKU: ${product.sku}')),
                  Chip(
                    backgroundColor:
                        product.inStock ? AppColors.primarySoft : const Color(0xFFFEE2E2),
                    label: Text(
                      product.inStock
                          ? 'In Stock (${product.availableStock} left)'
                          : 'Out of Stock',
                      style: TextStyle(
                        color: product.inStock ? AppColors.primaryDark : AppColors.error,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Text(
                product.name,
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 10),
              Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  Text(
                    MoneyFormatter.formatPaise(product.sellingPricePaise),
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                          color: AppColors.primaryDark,
                          fontWeight: FontWeight.w800,
                        ),
                  ),
                  if (hasDiscount) ...[
                    const SizedBox(width: 10),
                    Text(
                      MoneyFormatter.formatPaise(product.mrpPaise!),
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                            color: AppColors.textSecondary,
                            decoration: TextDecoration.lineThrough,
                          ),
                    ),
                    const SizedBox(width: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: AppColors.primary,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        'Save ${product.discountPercent}%',
                        style: const TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.w700,
                          fontSize: 12,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 20),
              Text(
                'About this item',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 8),
              Text(
                product.description.isNotEmpty
                    ? product.description
                    : 'Freshly sourced and quality-checked grocery item from FreshBasket.',
                style: Theme.of(context)
                    .textTheme
                    .bodyMedium
                    ?.copyWith(color: AppColors.textSecondary, height: 1.5),
              ),
              const SizedBox(height: 24),
              FilledButton.icon(
                onPressed: !product.inStock
                    ? null
                    : () async {
                        final auth = ref.read(authControllerProvider);
                        if (!auth.isAuthenticated) {
                          context.push('/login');
                          return;
                        }
                        try {
                          await ref.read(cartControllerProvider.notifier).addItem(product.id);
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(content: Text('${product.name} added to cart')),
                            );
                          }
                        } catch (e) {
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(content: Text(e.toString())),
                            );
                          }
                        }
                      },
                icon: const Icon(Icons.add_shopping_cart),
                label: Text(product.inStock ? 'Add to Cart' : 'Out of Stock'),
              ),
            ],
          );
        },
      ),
    );
  }
}
