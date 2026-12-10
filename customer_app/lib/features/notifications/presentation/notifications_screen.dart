import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/app_states.dart';
import '../data/notification_repository.dart';

class NotificationsScreen extends ConsumerWidget {
  const NotificationsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncData = ref.watch(notificationsProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          TextButton(
            onPressed: () async {
              await ref.read(notificationRepositoryProvider).markAllRead();
              ref.invalidate(notificationsProvider);
            },
            child: const Text('Mark all read'),
          ),
        ],
      ),
      body: asyncData.when(
        loading: () => const AppLoadingView(message: 'Loading notifications...'),
        error: (err, _) => AppErrorView(
          message: err.toString(),
          onRetry: () => ref.invalidate(notificationsProvider),
        ),
        data: (page) {
          if (page.items.isEmpty) {
            return const AppEmptyView(
              title: 'No notifications yet',
              subtitle: 'Order updates and offers will appear here.',
              icon: Icons.notifications_none_rounded,
            );
          }

          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(notificationsProvider),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: page.items.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final item = page.items[index];
                return Card(
                  color: item.isRead ? AppColors.surface : AppColors.primarySoft,
                  child: ListTile(
                    onTap: item.isRead
                        ? null
                        : () async {
                            await ref.read(notificationRepositoryProvider).markRead(item.id);
                            ref.invalidate(notificationsProvider);
                          },
                    leading: Icon(
                      item.isRead ? Icons.notifications_outlined : Icons.notifications_active_rounded,
                      color: item.isRead ? AppColors.textSecondary : AppColors.primary,
                    ),
                    title: Text(
                      item.title,
                      style: TextStyle(
                        fontWeight: item.isRead ? FontWeight.w600 : FontWeight.w800,
                      ),
                    ),
                    subtitle: Text(item.body),
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
