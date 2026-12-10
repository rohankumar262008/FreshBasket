class AddressLocation {
  const AddressLocation({required this.lat, required this.lng});

  final double lat;
  final double lng;

  Map<String, dynamic> toJson() => {'lat': lat, 'lng': lng};

  factory AddressLocation.fromJson(Map<String, dynamic> json) {
    return AddressLocation(
      lat: (json['lat'] as num).toDouble(),
      lng: (json['lng'] as num).toDouble(),
    );
  }
}

class CustomerAddress {
  const CustomerAddress({
    required this.id,
    required this.label,
    required this.recipientName,
    required this.phone,
    required this.line1,
    required this.line2,
    required this.landmark,
    required this.city,
    required this.state,
    required this.postalCode,
    this.location,
    required this.isDefault,
  });

  final String id;
  final String label;
  final String recipientName;
  final String phone;
  final String line1;
  final String line2;
  final String landmark;
  final String city;
  final String state;
  final String postalCode;
  final AddressLocation? location;
  final bool isDefault;

  String get shortSummary => '$line1, $city - $postalCode';

  factory CustomerAddress.fromJson(Map<String, dynamic> json) {
    final locRaw = json['location'];
    return CustomerAddress(
      id: (json['id'] as String?) ?? '',
      label: (json['label'] as String?) ?? 'Home',
      recipientName: (json['recipientName'] as String?) ?? '',
      phone: (json['phone'] as String?) ?? '',
      line1: (json['line1'] as String?) ?? '',
      line2: (json['line2'] as String?) ?? '',
      landmark: (json['landmark'] as String?) ?? '',
      city: (json['city'] as String?) ?? '',
      state: (json['state'] as String?) ?? '',
      postalCode: (json['postalCode'] as String?) ?? '',
      location: locRaw is Map<String, dynamic> ? AddressLocation.fromJson(locRaw) : null,
      isDefault: (json['isDefault'] as bool?) ?? false,
    );
  }
}
