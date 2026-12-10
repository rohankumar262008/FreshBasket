class DeliveryNotificationItem {
  const DeliveryNotificationItem({
    required this.id,
    required this.title,
    required this.body,
    required this.type,
    required this.isRead,
  });

  final String id;
  final String title;
  final String body;
  final String type;
  final bool isRead;

  factory DeliveryNotificationItem.fromJson(Map<String, dynamic> json) {
    return DeliveryNotificationItem(
      id: (json['id'] as String?) ?? '',
      title: (json['title'] as String?) ?? '',
      body: (json['body'] as String?) ?? '',
      type: (json['type'] as String?) ?? 'GENERAL',
      isRead: json['isRead'] == true,
    );
  }
}
