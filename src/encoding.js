/** Bytes → base64url, the form used by OAuth, JWT and web push. */
export const base64url = bytes =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export const base64urlText = text => base64url(new TextEncoder().encode(text));

/** One part of a JSON Web Token. */
export const jwtPart = value => base64urlText(JSON.stringify(value));

export const fromBase64url = text =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
