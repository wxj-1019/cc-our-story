/** 与 .NET 管线一致的基础安全头；直连 Next 时也需要这层兜底。 */
export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; img-src 'self' data: blob: https:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";

export function applySecurityHeaders(headers: Headers) {
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "same-origin");
  headers.set(
    "permissions-policy",
    "camera=(), microphone=(), geolocation=(self), payment=(), usb=()",
  );
  headers.set("content-security-policy", CONTENT_SECURITY_POLICY);
}
