const RAW_BASE = import.meta.env.VITE_API_URL || 'https://2xhyij6lxg.execute-api.ap-south-1.amazonaws.com/prod';
export const API_BASE = RAW_BASE.replace(/\/+$/, '');

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.error?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.error?.code || 'HTTP_ERROR';
    err.payload = data;
    throw err;
  }
  return data;
}

export function newIdempotencyKey(prefix = 'claim') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export const api = {
  health: () => request('/health'),
  stats: () => request('/stats'),
  events: (limit = 20) => request(`/events?limit=${limit}`),
  listBundles: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/bundles${q ? `?${q}` : ''}`);
  },
  createBundle: (body) => request('/bundles', { method: 'POST', body: JSON.stringify(body) }),
  listRequests: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/requests${q ? `?${q}` : ''}`);
  },
  createRequest: (body) => request('/requests', { method: 'POST', body: JSON.stringify(body) }),
  patchRequest: (requestId, body) =>
    request(`/requests/${encodeURIComponent(requestId)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  getMatches: (requestId) => request(`/matches?request_id=${encodeURIComponent(requestId)}`),
  listClaims: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/claims${q ? `?${q}` : ''}`);
  },
  createClaim: (body) => request('/claims', { method: 'POST', body: JSON.stringify(body) }),
  deliverClaim: (claimId) => request(`/claims/${encodeURIComponent(claimId)}/deliver`, { method: 'POST' }),
  releaseClaim: (claimId) => request(`/claims/${encodeURIComponent(claimId)}/release`, { method: 'POST' }),
  acknowledgeClaim: (claimId) =>
    request(`/claims/${encodeURIComponent(claimId)}/acknowledge`, { method: 'POST' }),
  seedDemo: () => request('/demo/seed', { method: 'POST', body: '{}' }),
};
