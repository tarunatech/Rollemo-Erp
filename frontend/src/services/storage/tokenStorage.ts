const ACCESS_TOKEN_KEY = 'rollamo_access_token';

export const tokenStorage = {
  getToken(): string | null {
    try {
      return window.localStorage.getItem(ACCESS_TOKEN_KEY);
    } catch {
      return null;
    }
  },
  setToken(token: string): void {
    try {
      window.localStorage.setItem(ACCESS_TOKEN_KEY, token);
    } catch {
      // Ignore storage quota errors
    }
  },
  clearToken(): void {
    try {
      window.localStorage.removeItem(ACCESS_TOKEN_KEY);
    } catch {
      // Ignore storage errors
    }
  },
};
