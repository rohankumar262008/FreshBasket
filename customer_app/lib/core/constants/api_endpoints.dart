/// REST API endpoints currently implemented in the FreshBasket Node.js backend (Phases 1-3).
class ApiEndpoints {
  const ApiEndpoints._();

  static const String health = '/health';

  // Phase 2: Customer Auth & Profile
  static const String otpRequest = '/auth/customer/otp/request';
  static const String otpVerify = '/auth/customer/otp/verify';
  static const String refresh = '/auth/refresh';
  static const String logout = '/auth/logout';
  static const String me = '/auth/me';

  static const String userProfile = '/users/profile';
  static const String userAvatarSignature = '/users/profile/avatar/signature';
  static const String userAvatarVerify = '/users/profile/avatar/verify';
  static const String userAvatar = '/users/profile/avatar';
  static const String userAddresses = '/users/addresses';
  static String userAddressById(String id) => '/users/addresses/$id';

  // Phase 3: Categories & Products
  static const String categories = '/categories';
  static String categoryByIdOrSlug(String idOrSlug) => '/categories/$idOrSlug';
  static const String products = '/products';
  static String productByIdOrSlug(String idOrSlug) => '/products/$idOrSlug';

  // Phase 5: Cart, Coupons, Orders & Payments
  static const String cart = '/cart';
  static const String cartItems = '/cart/items';
  static String cartItemByProduct(String productId) => '/cart/items/$productId';
  static const String cartCoupon = '/cart/coupon';
  static const String availableCoupons = '/coupons/available';

  static const String orders = '/orders';
  static String orderById(String orderId) => '/orders/$orderId';
  static String regenerateDeliveryOtp(String orderId) => '/orders/$orderId/delivery-otp/regenerate';
  static String cancelOrder(String orderId) => '/orders/$orderId/cancel';
  static String reorder(String orderId) => '/orders/$orderId/reorder';

  static const String razorpayCreateOrder = '/payments/razorpay/create-order';
  static const String razorpayVerify = '/payments/razorpay/verify';
  static const String razorpayFail = '/payments/razorpay/fail';

  // Phase 8: Notifications, FCM & Maps
  static const String fcmToken = '/users/fcm-token';
  static const String notifications = '/notifications';
  static String markNotificationRead(String id) => '/notifications/$id/read';
  static const String markAllNotificationsRead = '/notifications/read-all';
  static const String mapsReverseGeocode = '/maps/reverse-geocode';
}
