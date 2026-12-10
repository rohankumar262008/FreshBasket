import 'package:dio/dio.dart';

class ApiException implements Exception {
  const ApiException({
    required this.message,
    this.statusCode,
    this.code,
  });

  final String message;
  final int? statusCode;
  final String? code;

  factory ApiException.fromDio(DioException error) {
    final data = error.response?.data;
    if (data is Map<String, dynamic>) {
      final errObj = data['error'];
      if (errObj is Map<String, dynamic>) {
        return ApiException(
          message: (errObj['message'] ?? data['message'] ?? 'Request failed').toString(),
          statusCode: error.response?.statusCode,
          code: errObj['code']?.toString(),
        );
      }
      if (data['message'] != null) {
        return ApiException(
          message: data['message'].toString(),
          statusCode: error.response?.statusCode,
        );
      }
    }
    return ApiException(
      message: error.message ?? 'Network error occurred',
      statusCode: error.response?.statusCode,
    );
  }

  @override
  String toString() => message;
}
