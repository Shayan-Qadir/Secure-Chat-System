// Backend lives on the same machine that served this page, port 5000.
// Works for localhost on the PC and for the PC's LAN IP from a phone.
export const API_BASE = `http://${window.location.hostname}:5000`;
