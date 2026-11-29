/// Signed-in ReLooka user.
class AppUser {
  final String? id;
  final String name;
  final String email;
  final String mobile;
  final String pincode;
  final String gender;

  /// Unique ReLooka ID shown on the profile, e.g. RLK-7K2M9Q.
  final String reLookaId;

  /// Government / institute ID masked reference.
  final String? govId;

  /// Face Authentication Agent verification details (D:\Agents)
  final String? idType;
  final String? idVerificationStatus;
  final String? agentVerdict;
  final DateTime? verifiedAt;

  /// Platform tier and capabilities
  final String tier;
  final List<String> capabilities;

  const AppUser({
    this.id,
    required this.name,
    required this.email,
    required this.mobile,
    required this.pincode,
    required this.gender,
    required this.reLookaId,
    this.govId,
    this.idType,
    this.idVerificationStatus,
    this.agentVerdict,
    this.verifiedAt,
    this.tier = 'Silver',
    this.capabilities = const ['renter', 'lender'],
  });

  bool get isFaceAuthVerified =>
      idVerificationStatus == 'verified' || agentVerdict == 'VERIFIED';

  factory AppUser.fromJson(Map<String, dynamic> json) {
    final idVer = json['idVerification'] as Map<String, dynamic>?;
    final rawPhone = (json['phone'] ?? json['mobile'] ?? '').toString();
    final cleanMobile = rawPhone.replaceFirst(RegExp(r'^\+91'), '').trim();
    final rawId = (json['id'] ?? json['_id'])?.toString();
    final fallbackRlk = rawId != null && rawId.length >= 6
        ? 'RLK-${rawId.substring(rawId.length - 6).toUpperCase()}'
        : 'RLK-USER';

    DateTime? parsedVerifiedAt;
    if (idVer?['verifiedAt'] != null) {
      parsedVerifiedAt = DateTime.tryParse(idVer!['verifiedAt'].toString());
    }

    return AppUser(
      id: rawId,
      name: (json['name'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      mobile: cleanMobile,
      pincode: (json['pincode'] ?? '').toString().isNotEmpty
          ? json['pincode'].toString()
          : '400050',
      gender: (json['gender'] ?? '').toString().isNotEmpty
          ? json['gender'].toString()
          : 'Prefer not to say',
      reLookaId: (json['reLookaId'] ?? fallbackRlk).toString(),
      govId: idVer?['maskedRef']?.toString(),
      idType: idVer?['idType']?.toString(),
      idVerificationStatus: idVer?['status']?.toString(),
      agentVerdict: idVer?['agentVerdict']?.toString(),
      verifiedAt: parsedVerifiedAt,
      tier: (json['tier'] ?? 'Silver').toString(),
      capabilities: (json['capabilities'] as List?)
              ?.map((e) => e.toString())
              .toList() ??
          const ['renter', 'lender'],
    );
  }

  AppUser copyWith({
    String? govId,
    String? idType,
    String? idVerificationStatus,
    String? agentVerdict,
    DateTime? verifiedAt,
    List<String>? capabilities,
    String? tier,
  }) =>
      AppUser(
        id: id,
        name: name,
        email: email,
        mobile: mobile,
        pincode: pincode,
        gender: gender,
        reLookaId: reLookaId,
        govId: govId ?? this.govId,
        idType: idType ?? this.idType,
        idVerificationStatus: idVerificationStatus ?? this.idVerificationStatus,
        agentVerdict: agentVerdict ?? this.agentVerdict,
        verifiedAt: verifiedAt ?? this.verifiedAt,
        tier: tier ?? this.tier,
        capabilities: capabilities ?? this.capabilities,
      );

  /// "••••1234" style mask so the full ID is never displayed.
  String get maskedGovId {
    final id = govId;
    if (id == null || id.isEmpty) return 'Not added';
    final tail = id.length <= 4 ? id : id.substring(id.length - 4);
    return '••••$tail';
  }
}
