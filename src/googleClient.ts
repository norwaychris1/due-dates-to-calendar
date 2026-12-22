// The plugin's own Google sign-in client, a Desktop client made in Google Cloud for this plugin. Google says a
// desktop app's client secret "is obviously not treated as a secret", so shipping it is Google's own pattern.
import type { ClientConfig } from './pkce.ts';

export const BUILT_IN_CLIENT: ClientConfig = { clientId: '908318378703-48afqvj5ahvm7p0kmg7cm1cvt7oa4t5h.apps.googleusercontent.com', clientSecret: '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' };

// A client the user typed in wins over the built-in one; with neither, the plugin cannot sign in.
export function pickClient(ownId: string, ownSecret: string, builtIn: ClientConfig = BUILT_IN_CLIENT): ClientConfig | null {
  const id = ownId.trim();
  if (id) return { clientId: id, clientSecret: ownSecret.trim() || undefined };
  if (builtIn.clientId) return { clientId: builtIn.clientId, clientSecret: builtIn.clientSecret || undefined };
  return null;
}
