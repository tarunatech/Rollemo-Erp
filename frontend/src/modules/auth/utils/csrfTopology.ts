export type CsrfDeploymentTopology =
  | 'same-origin'
  | 'same-host-dev-port'
  | 'cross-subdomain'
  | 'cross-origin'
  | 'invalid';

export interface CsrfTopologyEvaluation {
  topology: CsrfDeploymentTopology;
  supported: boolean;
  reloadBootstrapSupported: boolean;
  reason: string;
}

function getRegistrableParentHint(hostname: string): string | null {
  const clean = hostname.trim().toLowerCase();
  if (!clean || clean === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(clean) || clean.includes(':')) {
    return null;
  }
  const labels = clean.split('.').filter(Boolean);
  if (labels.length < 3) {
    return clean;
  }
  return labels.slice(-2).join('.');
}

/**
 * Evaluates whether the current frontend origin + backend API base URL topology
 * supports HttpOnly refresh cookies paired with the JS-readable `rollamo_csrf`
 * double-submit cookie across browser reloads under the current backend configuration.
 */
export function evaluateCsrfDeploymentTopology(params: {
  frontendOrigin: string | null | undefined;
  apiBaseUrl: string;
}): CsrfTopologyEvaluation {
  if (!params.frontendOrigin) {
    return {
      topology: 'invalid',
      supported: false,
      reloadBootstrapSupported: false,
      reason: 'Frontend origin is unavailable',
    };
  }

  let frontUrl: URL;
  let apiUrl: URL;
  try {
    frontUrl = new URL(params.frontendOrigin);
    apiUrl = new URL(params.apiBaseUrl);
  } catch {
    return {
      topology: 'invalid',
      supported: false,
      reloadBootstrapSupported: false,
      reason: 'Invalid frontend origin or API base URL',
    };
  }

  if (frontUrl.protocol !== 'http:' && frontUrl.protocol !== 'https:') {
    return {
      topology: 'invalid',
      supported: false,
      reloadBootstrapSupported: false,
      reason: `Unsupported frontend protocol "${frontUrl.protocol}"`,
    };
  }

  if (frontUrl.protocol !== apiUrl.protocol) {
    return {
      topology: 'cross-origin',
      supported: false,
      reloadBootstrapSupported: false,
      reason: 'Protocol mismatch between frontend and API prevents secure cookie transport',
    };
  }

  if (frontUrl.origin === apiUrl.origin) {
    return {
      topology: 'same-origin',
      supported: true,
      reloadBootstrapSupported: true,
      reason: 'Same-origin deployment shares cookies cleanly under Path=/ and Path=/api/v1/auth',
    };
  }

  if (frontUrl.hostname.toLowerCase() === apiUrl.hostname.toLowerCase()) {
    return {
      topology: 'same-host-dev-port',
      supported: true,
      reloadBootstrapSupported: true,
      reason: 'Same hostname across ports shares cookies per RFC 6265 for local development',
    };
  }

  const frontParent = getRegistrableParentHint(frontUrl.hostname);
  const apiParent = getRegistrableParentHint(apiUrl.hostname);
  if (frontParent && apiParent && frontParent === apiParent) {
    return {
      topology: 'cross-subdomain',
      supported: false,
      reloadBootstrapSupported: false,
      reason:
        'Separate subdomains require backend COOKIE_DOMAIN configuration so rollamo_csrf can be read after browser reload',
    };
  }

  return {
    topology: 'cross-origin',
    supported: false,
    reloadBootstrapSupported: false,
    reason:
      'Cross-origin API deployment cannot expose the CSRF double-submit cookie to frontend JavaScript',
  };
}
