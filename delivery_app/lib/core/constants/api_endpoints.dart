class ApiEndpoints {
  const ApiEndpoints._();

  static const String deliveryLogin = '/auth/delivery/login';
  static const String refresh = '/auth/refresh';
  static const String logout = '/auth/logout';

  static const String profile = '/delivery/profile';
  static const String availability = '/delivery/availability';
  static const String location = '/delivery/location';
  static const String fcmToken = '/delivery/fcm-token';

  static const String orders = '/delivery/orders';
  static String orderDetail(String orderId) => '/delivery/orders/$orderId';
  static String respondOrder(String orderId) => '/delivery/orders/$orderId/respond';
  static String updateOrderStatus(String orderId) => '/delivery/orders/$orderId/status';

  static const String history = '/delivery/history';
  static const String earnings = '/delivery/earnings';

  static const String notifications = '/notifications';
  static String markNotificationRead(String id) => '/notifications/$id/read';
}
