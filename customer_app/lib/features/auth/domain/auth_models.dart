class CustomerUser {
  const CustomerUser({
    required this.id,
    required this.phone,
    required this.name,
    required this.email,
    required this.avatarUrl,
    required this.isPhoneVerified,
    this.defaultAddressId,
  });

  final String id;
  final String phone;
  final String name;
  final String email;
  final String avatarUrl;
  final bool isPhoneVerified;
  final String? defaultAddressId;

  String get displayName => name.isNotEmpty ? name : phone;

  factory CustomerUser.fromJson(Map<String, dynamic> json) {
    return CustomerUser(
      id: (json['id'] as String?) ?? '',
      phone: (json['phone'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      email: (json['email'] as String?) ?? '',
      avatarUrl: (json['avatarUrl'] as String?) ?? '',
      isPhoneVerified: (json['isPhoneVerified'] as bool?) ?? false,
      defaultAddressId: json['defaultAddressId'] as String?,
    );
  }
}

class OtpRequestResult {
  const OtpRequestResult({
    required this.phone,
    required this.expiresInSeconds,
    required this.resendAfterSeconds,
  });

  final String phone;
  final int expiresInSeconds;
  final int resendAfterSeconds;

  factory OtpRequestResult.fromJson(Map<String, dynamic> json) {
    return OtpRequestResult(
      phone: (json['phone'] as String?) ?? '',
      expiresInSeconds: (json['expiresInSeconds'] as num?)?.toInt() ?? 300,
      resendAfterSeconds: (json['resendAfterSeconds'] as num?)?.toInt() ?? 60,
    );
  }
}

class AuthSession {
  const AuthSession({
    required this.user,
    required this.isNewUser,
    required this.accessToken,
    required this.refreshToken,
  });

  final CustomerUser user;
  final bool isNewUser;
  final String accessToken;
  final String refreshToken;

  factory AuthSession.fromJson(Map<String, dynamic> json) {
    return AuthSession(
      user: CustomerUser.fromJson((json['user'] as Map<String, dynamic>?) ?? const {}),
      isNewUser: (json['isNewUser'] as bool?) ?? false,
      accessToken: (json['accessToken'] as String?) ?? '',
      refreshToken: (json['refreshToken'] as String?) ?? '',
    );
  }
}
