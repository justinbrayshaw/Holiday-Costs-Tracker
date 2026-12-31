export class AccessSessionExpiredError extends Error {
  constructor(message = 'Your access session may have expired — please reload the page.') {
    super(message);
    this.name = 'AccessSessionExpiredError';
  }
}

let onUnauthorized = null;

/**
 * Registers a callback invoked whenever a non-auth API request returns `401`,
 * returning the app cleanly to the sign-in screen on session expiry.
 */
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

/**
 * Sends a JSON API request with credentials, standard CSRF header, and error extraction.
 */
async function request(url, options = {}) {
  const config = {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(options.headers || {}),
    },
    ...options,
  };

  if (config.body && typeof config.body !== 'string') {
    config.body = JSON.stringify(config.body);
  }

  const res = await fetch(url, config);
  if (res.type === 'opaqueredirect') {
    throw new AccessSessionExpiredError();
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json() : null;

  if (res.status === 401 && onUnauthorized && !url.startsWith('/api/auth/')) {
    onUnauthorized();
  }

  if (!res.ok) {
    if (!isJson && (res.status === 401 || res.status === 403 || contentType.includes('text/html'))) {
      throw new AccessSessionExpiredError();
    }
    throw new Error(data?.error || `Request failed (${res.status})`);
  }

  if (!isJson) {
    throw new AccessSessionExpiredError();
  }

  return data;
}

/**
 * Downloads a binary/text export via `fetch` instead of a plain `<a href>` navigation,
 * so expired sessions (`401`) trigger the auth handler instead of displaying raw JSON.
 */
export async function downloadApiFile(url, fallbackFilename) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });

  if (res.status === 401 && onUnauthorized) {
    onUnauthorized();
    throw new Error('Session expired — please sign in again');
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok) {
    const data = contentType.includes('application/json') ? await res.json() : null;
    if (!data && contentType.includes('text/html')) {
      throw new AccessSessionExpiredError();
    }
    throw new Error(data?.error || `Download failed (${res.status})`);
  }

  if (contentType.includes('text/html')) {
    throw new AccessSessionExpiredError();
  }

  const disposition = res.headers.get('content-disposition') || '';
  const filenameMatch = /filename="([^"]+)"/i.exec(disposition);
  const filename = filenameMatch?.[1] || fallbackFilename;

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Client wrapper around the REST API endpoints.
 */
export const api = {
  getSession: () => request('/api/auth/session'),
  login: (username, password) =>
    request('/api/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),

  getMetadata: () => request('/api/metadata'),
  getFxRates: ({ signal } = {}) => request('/api/fx/rates', { signal }),
  getDashboard: (plannedIds = [], { signal } = {}) => {
    const qs = plannedIds.length > 0 ? `?plannedIds=${plannedIds.join(',')}` : '';
    return request(`/api/dashboard${qs}`, { signal });
  },
  getInsights: (plannedIds = [], { signal } = {}) => {
    const qs = plannedIds.length > 0 ? `?plannedIds=${plannedIds.join(',')}` : '';
    return request(`/api/insights${qs}`, { signal });
  },
  getProjections: ({
    horizonMonths = null,
    plannedIds = [],
    extraMonthlyPence = 0,
    oneOffTopUpPence = 0,
    extraMonthlyStartMonth = null,
    oneOffTopUpMonth = null,
    includeInterest = true,
    signal,
  } = {}) => {
    const params = new URLSearchParams();
    if (horizonMonths != null) {
      params.set('horizonMonths', String(horizonMonths));
    }
    if (plannedIds.length > 0) params.set('plannedIds', plannedIds.join(','));
    if (extraMonthlyPence > 0) {
      params.set('extraMonthlyPence', String(extraMonthlyPence));
      if (extraMonthlyStartMonth) {
        params.set('extraMonthlyStartMonth', extraMonthlyStartMonth);
      }
    }
    if (oneOffTopUpPence > 0) {
      params.set('oneOffTopUpPence', String(oneOffTopUpPence));
      if (oneOffTopUpMonth) {
        params.set('oneOffTopUpMonth', oneOffTopUpMonth);
      }
    }
    if (includeInterest === false) params.set('includeInterest', '0');
    const qs = params.toString();
    return request(`/api/projections${qs ? `?${qs}` : ''}`, { signal });
  },

  getHolidays: ({ signal } = {}) => request('/api/holidays', { signal }),
  getHolidayFiles: (holidayId, { signal } = {}) =>
    request(`/api/holidays/${holidayId}/files`, { signal }),
  uploadHolidayFile: (holidayId, file, { onProgress } = {}) =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const qs = new URLSearchParams({ filename: file.name }).toString();
      xhr.open('POST', `/api/holidays/${holidayId}/files?${qs}`);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');

      if (typeof onProgress === 'function') {
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            onProgress(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
          }
        };
      }

      xhr.onload = () => {
        const contentType = (xhr.getResponseHeader('content-type') || '').toLowerCase();
        const isJson = contentType.includes('application/json');
        let data = null;
        if (isJson) {
          try {
            data = JSON.parse(xhr.responseText);
          } catch {
            data = null;
          }
        }

        if (xhr.status === 401 && onUnauthorized) {
          onUnauthorized();
        }

        if (xhr.status >= 200 && xhr.status < 300) {
          if (!isJson || !data) {
            reject(new AccessSessionExpiredError());
            return;
          }
          resolve(data);
          return;
        }

        if (
          !isJson &&
          (xhr.status === 401 || xhr.status === 403 || contentType.includes('text/html'))
        ) {
          reject(new AccessSessionExpiredError());
          return;
        }

        if (xhr.status === 413 && !data?.error) {
          reject(new Error('File is too large for upload (90 MB max for videos, 20 MB for docs/images)'));
          return;
        }

        reject(new Error(data?.error || `Upload failed (${xhr.status})`));
      };

      xhr.onerror = () => {
        reject(new Error('Network error while uploading file'));
      };

      xhr.onabort = () => {
        reject(new Error('Upload cancelled'));
      };

      xhr.send(file);
    }),
  deleteHolidayFile: (holidayId, fileId) =>
    request(`/api/holidays/${holidayId}/files/${fileId}`, { method: 'DELETE' }),
  createHoliday: (body) => request('/api/holidays', { method: 'POST', body }),
  updateHoliday: (id, body) => request(`/api/holidays/${id}`, { method: 'PUT', body }),
  updateHolidayStatus: (id, status) =>
    request(`/api/holidays/${id}/status`, { method: 'PATCH', body: { status } }),
  cloneHoliday: (id, body) => request(`/api/holidays/${id}/clone`, { method: 'POST', body }),
  deleteHoliday: (id, deleteExpenses = false) =>
    request(`/api/holidays/${id}${deleteExpenses ? '?deleteExpenses=true' : ''}`, {
      method: 'DELETE',
    }),

  getExpenses: ({ signal } = {}) => request('/api/expenses', { signal }),
  createExpense: (body) => request('/api/expenses', { method: 'POST', body }),
  createExpensesBatch: (expenses) =>
    request('/api/expenses/batch', { method: 'POST', body: { expenses } }),
  bulkExpenses: (body) => request('/api/expenses/bulk', { method: 'POST', body }),
  updateExpense: (id, body) => request(`/api/expenses/${id}`, { method: 'PUT', body }),
  toggleExpensePaid: (id, body) =>
    request(`/api/expenses/${id}/toggle-paid`, { method: 'PATCH', body }),
  deleteExpense: (id) => request(`/api/expenses/${id}`, { method: 'DELETE' }),

  getContributions: ({ signal } = {}) => request('/api/contributions', { signal }),
  createContribution: (body) => request('/api/contributions', { method: 'POST', body }),
  updateContribution: (id, body) => request(`/api/contributions/${id}`, { method: 'PUT', body }),
  deleteContribution: (id) => request(`/api/contributions/${id}`, { method: 'DELETE' }),

  getAdjustments: ({ signal } = {}) => request('/api/adjustments', { signal }),
  createAdjustment: (body) => request('/api/adjustments', { method: 'POST', body }),
  updateAdjustment: (id, body) => request(`/api/adjustments/${id}`, { method: 'PUT', body }),
  deleteAdjustment: (id) => request(`/api/adjustments/${id}`, { method: 'DELETE' }),
  previewReconcile: (body) =>
    request('/api/adjustments/reconcile/preview', { method: 'POST', body }),
  commitReconcile: (body) =>
    request('/api/adjustments/reconcile', { method: 'POST', body }),

  getSettings: ({ signal } = {}) => request('/api/settings', { signal }),
  getSystemStatus: ({ signal } = {}) => request('/api/settings/status', { signal }),
  updateSettings: (body) => request('/api/settings', { method: 'PUT', body }),
  updateLists: (body) => request('/api/settings/lists', { method: 'PUT', body }),
  updateCredentials: (body) => request('/api/settings/credentials', { method: 'PUT', body }),

  previewRestoreBackup: (backup) =>
    request('/api/backups/restore/preview', { method: 'POST', body: { backup } }),
  restoreBackup: (body) => request('/api/backups/restore', { method: 'POST', body }),

  getActivity: ({ signal } = {}) => request('/api/activity', { signal }),

  getAdminOverview: ({ includeArchived = false, signal } = {}) =>
    request(`/api/admin/overview${includeArchived ? '?includeArchived=1' : ''}`, { signal }),
  createAdminHousehold: (body) => request('/api/admin/households', { method: 'POST', body }),
  renameAdminHousehold: (id, body) =>
    request(`/api/admin/households/${id}`, { method: 'PUT', body }),
  archiveAdminHousehold: (id) =>
    request(`/api/admin/households/${id}`, { method: 'DELETE' }),
  createAdminUser: (body) => request('/api/admin/users', { method: 'POST', body }),
  updateAdminUser: (id, body) => request(`/api/admin/users/${id}`, { method: 'PUT', body }),
  deleteAdminUser: (id) => request(`/api/admin/users/${id}`, { method: 'DELETE' }),
};
