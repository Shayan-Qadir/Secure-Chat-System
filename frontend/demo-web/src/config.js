// The Parcel dev server proxies /api and /socket.io to the backend (see
// .proxyrc.json), so the app always talks to the same origin it was loaded
// from. One origin means one HTTPS certificate to accept on a phone, and
// HTTPS is required for microphone access (voice messages).
export const API_BASE = window.location.origin;
