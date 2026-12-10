import 'package:dio/dio.dart';

class ApiException implements Exception {
  const ApiException({
    required this.message,
    this.code = 'UNKNOWN_ERROR',
    this.statusCode,
    this.details = const [],
  });

  final String message;
  final String code;
  final int? statusCode;
  final List<dynamic> details;

  factory ApiException.fromDioException(DioException err) {
    final response = err.response;
    if (response != null && response.data is Map<String, dynamic>) {
      final data = response.data as Map<String, dynamic>;
      final errorObj = data['error'];
      return ApiException(
        message: (data['message'] as String?) ?? 'Request failed',
        code: errorObj is Map<String, dynamic>
            ? (errorObj['code'] as String?) ?? 'API_ERROR'
            : 'API_ERROR',
        statusCode: response.statusCode,
        details: errorObj is Map<String, dynamic> && errorObj['details'] is List
            ? (errorObj['details'] as List)
            : const [],
      );
    }

    if (err.type == DioExceptionType.connectionTimeout ||
        err.type == DioExceptionType.receiveTimeout ||
        err.type == DioExceptionType.connectionError) {
      return const ApiException(
        message: 'Unable to reach FreshBasket server. Check your connection.',
        code: 'NETWORK_ERROR',
      );
    }

    return ApiException(
      message: err.message ?? 'Unexpected network error',
      code: 'NETWORK_ERROR',
      statusCode: response?.statusCode,
    );
  }

  @override
  String toString() => message;
}
