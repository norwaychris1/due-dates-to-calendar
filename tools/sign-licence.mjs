// Signs a licence key. The ThriveCart webhook does the same steps with the Cloudflare secret TOOLBELT_SIGNING_KEY (Mac step):
// payload "email|due-dates-to-calendar|order id", key "DDC1.<b64url payload>.<b64url sig>".
// Usage (tests and manual checks): import { sign } from './sign-licence.mjs'; await sign(privateJwk, email, orderId)
const b64u = (bytes) => Buffer.from(bytes).toString('base64url');
export async function sign(privateJwk, email, orderId, product = 'due-dates-to-calendar') {
  const key = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const payload = new TextEncoder().encode(`${email}|${product}|${orderId}`);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, payload));
  return `DDC1.${b64u(payload)}.${b64u(sig)}`;
}
