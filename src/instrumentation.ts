import { recordError } from './lib/monitoring';

export async function register() {
  // No third-party monitoring credentials are required.
}

export function onRequestError(error: unknown) {
  recordError(error, { source: 'instrumentation' });
}
