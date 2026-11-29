import 'package:dio/dio.dart';

final class ApiException implements Exception {
  const ApiException(this.status, this.code, this.message, [this.requestId]);

  factory ApiException.fromDio(DioException error) {
    final response = error.response;
    final body = response?.data;
    final envelope = body is Map<String, dynamic> ? body['error'] : null;
    if (envelope is Map<String, dynamic>) {
      return ApiException(
        response!.statusCode ?? 0,
        envelope['code'] as String? ?? 'UNKNOWN',
        envelope['message'] as String? ?? '',
        envelope['requestId'] as String?,
      );
    }
    final code = switch (error.type) {
      DioExceptionType.connectionTimeout ||
      DioExceptionType.sendTimeout ||
      DioExceptionType.receiveTimeout => 'TIMEOUT',
      DioExceptionType.connectionError => 'OFFLINE',
      _ => 'UNKNOWN',
    };
    return ApiException(response?.statusCode ?? 0, code, error.message ?? '');
  }

  final int status;
  final String code;
  final String message;
  final String? requestId;

  @override
  String toString() => 'ApiException($status, $code, $requestId)';
}
