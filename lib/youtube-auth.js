export function isGoogleReauthRequired(error) {
  const candidates = [
    error?.response?.data?.error,
    error?.response?.data?.error_description,
    error?.code,
    error?.cause?.message,
    error?.message
  ].filter(Boolean).map(value => String(value).toLowerCase());
  return candidates.some(value =>
    value === "invalid_grant" ||
    value.includes("token has been expired or revoked") ||
    value.includes("invalid_grant")
  );
}

export const GOOGLE_REAUTH_REQUIRED_MESSAGE =
  "Google/YouTube bağlantısının yenilenmesi gerekiyor. Yönetim panelindeki “YouTube kanalını yeniden bağla” bağlantısını açıp aynı kanala tekrar izin verin. Otomasyon güvenlik nedeniyle kapalı kalacaktır.";
