import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../auth/domain/auth_models.dart';
import '../domain/address_model.dart';

typedef CloudinaryUploadFn = Future<void> Function({
  required String cloudName,
  required String apiKey,
  required int timestamp,
  required String signature,
  required String folder,
  required String assetLeafId,
  required Uint8List bytes,
  required String filename,
});

Future<void> _defaultCloudinaryUpload({
  required String cloudName,
  required String apiKey,
  required int timestamp,
  required String signature,
  required String folder,
  required String assetLeafId,
  required Uint8List bytes,
  required String filename,
}) async {
  final form = FormData.fromMap({
    'file': MultipartFile.fromBytes(bytes, filename: filename),
    'api_key': apiKey,
    'timestamp': timestamp.toString(),
    'signature': signature,
    'folder': folder,
    'public_id': assetLeafId,
    'allowed_formats': 'jpg,jpeg,png,webp',
  });
  await Dio().post<void>('https://api.cloudinary.com/v1_1/$cloudName/image/upload', data: form);
}

final profileRepositoryProvider = Provider<ProfileRepository>((ref) {
  return ProfileRepository(client: ref.watch(apiClientProvider));
});

class ProfileRepository {
  ProfileRepository({
    required ApiClient client,
    CloudinaryUploadFn? cloudinaryUploader,
  })  : _client = client,
        _cloudinaryUploader = cloudinaryUploader ?? _defaultCloudinaryUpload;

  final ApiClient _client;
  final CloudinaryUploadFn _cloudinaryUploader;

  Future<CustomerUser> updateProfile({
    String? name,
    String? email,
  }) async {
    try {
      final res = await _client.dio.patch(
        ApiEndpoints.userProfile,
        data: {
          if (name != null) 'name': name.trim(),
          if (email != null) 'email': email.trim(),
        },
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CustomerUser.fromJson((data['user'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<List<CustomerAddress>> listAddresses() async {
    try {
      final res = await _client.dio.get(ApiEndpoints.userAddresses);
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      final list = (data['addresses'] as List?) ?? const [];
      return list.whereType<Map<String, dynamic>>().map(CustomerAddress.fromJson).toList();
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CustomerAddress> createAddress({
    required String label,
    required String recipientName,
    required String phone,
    required String line1,
    String line2 = '',
    String landmark = '',
    required String city,
    required String state,
    required String postalCode,
    AddressLocation? location,
    bool isDefault = false,
  }) async {
    try {
      final res = await _client.dio.post(
        ApiEndpoints.userAddresses,
        data: {
          'label': label,
          'recipientName': recipientName.trim(),
          'phone': phone.trim(),
          'line1': line1.trim(),
          'line2': line2.trim(),
          'landmark': landmark.trim(),
          'city': city.trim(),
          'state': state.trim(),
          'postalCode': postalCode.trim(),
          if (location != null) 'location': location.toJson(),
          'isDefault': isDefault,
        },
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CustomerAddress.fromJson((data['address'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CustomerAddress> setDefaultAddress(String addressId) async {
    try {
      final res = await _client.dio.patch(
        ApiEndpoints.userAddressById(addressId),
        data: {'isDefault': true},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CustomerAddress.fromJson((data['address'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<void> deleteAddress(String addressId) async {
    try {
      await _client.dio.delete(ApiEndpoints.userAddressById(addressId));
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CustomerUser> uploadProfilePhoto({
    required Uint8List bytes,
    required String filename,
    required String mimeType,
  }) async {
    try {
      final sigRes = await _client.dio.post(
        ApiEndpoints.userAvatarSignature,
        data: {
          'mimeType': mimeType,
          'fileSizeBytes': bytes.lengthInBytes,
        },
      );
      final sigData = (sigRes.data?['data'] as Map<String, dynamic>?) ?? const {};
      final cloudName = (sigData['cloudName'] as String?) ?? '';
      final apiKey = (sigData['apiKey'] as String?) ?? '';
      final timestamp = (sigData['timestamp'] as num?)?.toInt() ?? 0;
      final signature = (sigData['signature'] as String?) ?? '';
      final folder = (sigData['folder'] as String?) ?? '';
      final publicId = (sigData['publicId'] as String?) ?? '';
      final assetLeafId = (sigData['assetLeafId'] as String?) ?? '';

      await _cloudinaryUploader(
        cloudName: cloudName,
        apiKey: apiKey,
        timestamp: timestamp,
        signature: signature,
        folder: folder,
        assetLeafId: assetLeafId,
        bytes: bytes,
        filename: filename,
      );

      final verifyRes = await _client.dio.post(
        ApiEndpoints.userAvatarVerify,
        data: {'publicId': publicId},
      );
      final verifyData = (verifyRes.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CustomerUser.fromJson((verifyData['user'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<CustomerUser> removeProfilePhoto() async {
    try {
      final res = await _client.dio.delete(ApiEndpoints.userAvatar);
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return CustomerUser.fromJson((data['user'] as Map<String, dynamic>?) ?? const {});
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }

  Future<ReverseGeocodeResult> reverseGeocode({
    required double lat,
    required double lng,
  }) async {
    try {
      final res = await _client.dio.get(
        ApiEndpoints.mapsReverseGeocode,
        queryParameters: {'lat': lat, 'lng': lng},
      );
      final data = (res.data?['data'] as Map<String, dynamic>?) ?? const {};
      return ReverseGeocodeResult.fromJson(data);
    } on DioException catch (err) {
      throw ApiException.fromDioException(err);
    }
  }
}
