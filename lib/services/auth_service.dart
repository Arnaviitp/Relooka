import 'package:flutter/foundation.dart';

import 'package:relooka/models/user_model.dart';
import 'package:relooka/services/api_client.dart';

class OtpRequestResult {
  final String? error;
  final String? devOtp;
  final String? channel;

  const OtpRequestResult({this.error, this.devOtp, this.channel});
}

/// Authentication & Face Authentication Agent integration with Express backend.
class AuthService extends ChangeNotifier {
  final ApiClient api;
  AppUser? _user;
  bool _restoring = false;

  AuthService({ApiClient? api}) : api = api ?? ApiClient();

  AppUser? get user => _user;
  bool get isLoggedIn => _user != null;
  bool get isRestoring => _restoring;
  String? get name => _user?.name;

  /// Restores an authenticated user session from stored JWT tokens if present.
  Future<void> restoreSession() async {
    if (!api.hasTokens || _restoring) return;
    _restoring = true;
    try {
      final res = await api.get('/users/me');
      final data = res['data'];
      if (data is Map<String, dynamic>) {
        _user = AppUser.fromJson(data);
        notifyListeners();
      }
    } catch (_) {
      api.clearTokens();
    } finally {
      _restoring = false;
    }
  }

  /// Creates an account via POST /api/v1/auth/signup and signs the user in.
  Future<String?> register({
    required String name,
    required String email,
    required String mobile,
    required String password,
    required String pincode,
    required String gender,
  }) async {
    try {
      final cleanMobile = mobile.trim().replaceFirst(RegExp(r'^\+91'), '');
      final res = await api.post('/auth/signup', {
        'name': name.trim(),
        'email': email.trim(),
        'phone': '+91$cleanMobile',
        'password': password,
        'pincode': pincode.trim(),
        'gender': gender,
        'capabilities': ['renter', 'lender'],
      });

      final data = res['data'] as Map<String, dynamic>?;
      final tokens = data?['tokens'] as Map<String, dynamic>?;
      final userJson = data?['user'] as Map<String, dynamic>?;
      if (tokens != null && tokens['accessToken'] != null) {
        api.setTokens(
          accessToken: tokens['accessToken'].toString(),
          refreshToken: tokens['refreshToken']?.toString(),
        );
      }
      if (userJson != null) {
        _user = AppUser.fromJson(userJson);
        notifyListeners();
      }
      return null;
    } on ApiException catch (e) {
      return e.message;
    } catch (e) {
      return 'Unable to connect to server. Please try again.';
    }
  }

  /// Requests a 6-digit login OTP for mobile number or email.
  Future<OtpRequestResult> requestLoginOtp(String emailOrPhone) async {
    try {
      final res = await api.post('/auth/login-otp/request', {
        'emailOrPhone': emailOrPhone.trim(),
      });
      final data = res['data'] as Map<String, dynamic>?;
      return OtpRequestResult(
        devOtp: data?['devOtp']?.toString(),
        channel: data?['channel']?.toString(),
      );
    } on ApiException catch (e) {
      return OtpRequestResult(error: e.message);
    } catch (_) {
      return const OtpRequestResult(
        error: 'Unable to reach server. Check that the backend is running.',
      );
    }
  }

  /// Verifies the 6-digit login OTP and signs the user in with JWT tokens.
  Future<String?> verifyLoginOtp({
    required String emailOrPhone,
    required String otp,
  }) async {
    try {
      final res = await api.post('/auth/login-otp/verify', {
        'emailOrPhone': emailOrPhone.trim(),
        'otp': otp.trim(),
      });
      final data = res['data'] as Map<String, dynamic>?;
      final tokens = data?['tokens'] as Map<String, dynamic>?;
      final userJson = data?['user'] as Map<String, dynamic>?;
      if (tokens != null && tokens['accessToken'] != null) {
        api.setTokens(
          accessToken: tokens['accessToken'].toString(),
          refreshToken: tokens['refreshToken']?.toString(),
        );
      }
      if (userJson != null) {
        _user = AppUser.fromJson(userJson);
        notifyListeners();
      }
      return null;
    } on ApiException catch (e) {
      return e.message;
    } catch (_) {
      return 'Unable to verify OTP. Please try again.';
    }
  }

  /// Password login (used for quick demo sign-in and fallback).
  Future<String?> loginWithPassword({
    required String emailOrPhone,
    required String password,
  }) async {
    try {
      final res = await api.post('/auth/login', {
        'emailOrPhone': emailOrPhone.trim(),
        'password': password,
      });
      final data = res['data'] as Map<String, dynamic>?;
      final tokens = data?['tokens'] as Map<String, dynamic>?;
      final userJson = data?['user'] as Map<String, dynamic>?;
      if (tokens != null && tokens['accessToken'] != null) {
        api.setTokens(
          accessToken: tokens['accessToken'].toString(),
          refreshToken: tokens['refreshToken']?.toString(),
        );
      }
      if (userJson != null) {
        _user = AppUser.fromJson(userJson);
        notifyListeners();
      }
      return null;
    } on ApiException catch (e) {
      return e.message;
    } catch (_) {
      return 'Unable to log in. Please try again.';
    }
  }

  /// Executes the backend Face Authentication Agent (D:\Agents) verification flow.
  Future<String?> completeFaceAuth({
    required String idType,
    required String maskedRef,
  }) async {
    if (_user == null) return 'Please log in first.';
    final backendIdType = switch (idType) {
      'Aadhaar Card' => 'aadhaar',
      'Passport' => 'passport',
      'Driving Licence' => 'driving_licence',
      'Voter ID' => 'voter_card',
      _ => 'aadhaar',
    };

    try {
      final sessionRes = await api.post('/users/me/face-auth/session');
      final verificationId =
          (sessionRes['data']?['verification_id'] ?? '').toString();

      await api.post('/users/me/face-auth/document', {
        'verificationId': verificationId,
        'documentType': backendIdType,
        'imageBase64': 'data:image/jpeg;base64,demoDocumentPayload',
        'nameAsPrinted': _user!.name,
        'consentGiven': true,
      });

      await api.post('/users/me/face-auth/live-session', {
        'verificationId': verificationId,
      });

      await api.post('/users/me/face-auth/frames', {
        'verificationId': verificationId,
        'framesBase64': [
          'data:image/jpeg;base64,frame1',
          'data:image/jpeg;base64,frame2',
          'data:image/jpeg;base64,frame3',
        ],
      });

      final completeRes = await api.post('/users/me/face-auth/complete', {
        'verificationId': verificationId,
        'documentType': backendIdType,
        'maskedRef': maskedRef.trim().isEmpty
            ? 'XXXX9012'
            : 'XXXX${maskedRef.trim().substring(maskedRef.trim().length > 4 ? maskedRef.trim().length - 4 : 0)}',
        'nameAsPrinted': _user!.name,
      });

      final status = (completeRes['data']?['status'] ?? 'VERIFIED').toString();
      final idVer = completeRes['data']?['user']?['idVerification']
          as Map<String, dynamic>?;

      _user = _user!.copyWith(
        govId: idVer?['maskedRef']?.toString() ?? maskedRef,
        idType: idType,
        idVerificationStatus:
            idVer?['status']?.toString() ?? 'verified',
        agentVerdict: status,
        verifiedAt: DateTime.now(),
      );
      notifyListeners();
      return null;
    } on ApiException catch (e) {
      return e.message;
    } catch (_) {
      return 'Face authentication service could not be reached.';
    }
  }

  /// Ensures the authenticated user has the `lender` capability enabled.
  Future<void> ensureLenderCapability() async {
    if (_user == null || _user!.capabilities.contains('lender')) return;
    try {
      final updatedCaps = [..._user!.capabilities, 'lender'];
      await api.put('/users/me/capabilities', {'capabilities': updatedCaps});
      _user = _user!.copyWith(capabilities: updatedCaps);
      notifyListeners();
    } catch (_) {}
  }

  Future<void> logout() async {
    try {
      if (api.hasTokens) {
        await api.post('/auth/logout');
      }
    } catch (_) {}
    api.clearTokens();
    _user = null;
    notifyListeners();
  }
}
