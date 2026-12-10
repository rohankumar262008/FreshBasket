import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../data/notification_repository.dart';

class DeliveryNotificationsScreen extends ConsumerWidget {
  const DeliveryNotificationsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncList = ref.watch(deliveryNotificationsProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Dispatch Alerts')),
      body: asyncList.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(child: Text(err.toString())),
        data: (items) {
          if (items.isEmpty) {
            return const Center(
              child: Text('No notifications yet', style: TextStyle(color: AppColors.textSecondary)),
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: items.length,
            separatorBuilder: (_, _) => const SizedBox(height: 10),
            itemBuilder: (context, index) {
              final item = items[index];
              return Card(
                color: item.isRead ? AppColors.surface : AppColors.primarySoft,
                child: ListTile(
                  onTap: item.isRead
                      ? null
                      : () async {
                          await ref.read(deliveryNotificationRepoProvider).markRead(item.id);
                          ref.invalidate(deliveryNotificationsProvider);
                        },
                  title: Text(
                    item.title,
                    style: TextStyle(fontWeight: item.isRead ? FontWeight.w600 : FontWeight.bold),
                  ),
                  subtitle: Text(item.body),
                ),
              );
            },
          );
        },
      ),
    );
  }
}
