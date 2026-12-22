// The public half of the shared licence signing key (ECDSA P-256, JWK): the same one the Author Toolbelt, Near Match, Plan Bars,
// Row Barcodes and Overlay Check ship. The ThriveCart webhook signs every product with the one Cloudflare secret TOOLBELT_SIGNING_KEY;
// the key prefix and product name keep each product's keys apart. Never make a new pair for this plugin and never commit a private key.
export const PUBLIC_KEY: JsonWebKey = {"key_ops":["verify"],"ext":true,"kty":"EC","x":"0WuHd4RmD3YpF8Dzum3_rWypJjOIolarKTvSBDeP-Lk","y":"xuk3WAb9Ss3bGWSUsMTBWgxZNliRdpZhHLiXmm7x5mE","crv":"P-256"};
