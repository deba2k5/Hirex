export function toUserDto(userDoc) {
  if (!userDoc) return null;
  return {
    id: userDoc._id.toString(),
    email: userDoc.email,
    displayName: userDoc.displayName ?? null,
    year: userDoc.year ?? null,
    department: userDoc.department ?? null,
    enrollmentNo: userDoc.enrollmentNo ?? null,
    role: userDoc.role,
    faceEnrolled: Boolean(userDoc.faceEnrolled),
    enrollmentStatus: userDoc.enrollmentStatus ?? 'pending',
    orgId: userDoc.orgId ? String(userDoc.orgId) : null,
    freeTrial: Boolean(userDoc.freeTrial),
    // accounts created before verification existed count as verified
    emailVerified: userDoc.emailVerified !== false,
    sso: Boolean(userDoc.sso?.sub),
    auth0: Boolean(userDoc.auth0?.sub),
    // Auth0 sign-ups arrive without these and fill them in once before their first exam
    profileComplete: userDoc.role !== 'candidate' || Boolean(userDoc.year && userDoc.department && userDoc.enrollmentNo),
    proUntil: userDoc.proUntil && new Date(userDoc.proUntil) > new Date() ? new Date(userDoc.proUntil).toISOString() : null,
  };
}
