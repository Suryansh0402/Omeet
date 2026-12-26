import { SESSION_KEY, SESSION_EXPIRED, revokeSession } from "../lib/chatSession";
import { API_BASE_URL } from "../lib/api";
import React, { createContext, useContext, useEffect, useRef, useState } from "react";

export interface AuthUser {
  id: string;
  googleId: string;
  name: string;
  email: string;
  username: string;
  avatarUrl: string;
  initials: string;
  phone?: string;
  bio?: string;
  gender?: "male" | "female" | "others";
  timezone: string;
  isOnboarded: boolean;
}

export interface OnboardingPayload {
  username: string;
  name: string;
  avatarUrl: string;
  phone?: string;
  bio?: string;
  gender?: "male" | "female" | "others";
  timezone: string;
}

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  loginWithGoogle: (idToken: string) => Promise<void>;
  checkUsernameAvailable: (username: string) => boolean;
  completeOnboarding: (data: OnboardingPayload) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const STORAGE_KEY = "omeet_auth_user";

// Reserved system usernames that cannot be registered
const TAKEN_USERNAMES = new Set([
  "admin",
  "administrator",
  "system",
  "root",
  "omeet",
  "support",
  "help",
]);

export const defaultGoogleAccounts: AuthUser[] = [];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const pendingToken = useRef<string | null>(null);

  useEffect(() => {
    // Check if user is already logged in from localStorage
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const saved = JSON.parse(stored);
        if (localStorage.getItem(SESSION_KEY) && saved?.isOnboarded && saved.id) setUser(saved);
      }
    } catch (e) {
      console.error("Failed to load auth state from storage", e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const expire = () => {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(STORAGE_KEY);
      setUser(null);
    };
    window.addEventListener(SESSION_EXPIRED, expire);
    return () => window.removeEventListener(SESSION_EXPIRED, expire);
  }, []);

  const checkUsernameAvailable = (username: string): boolean => {
    const normalized = username.trim().toLowerCase();
    if (!normalized || normalized.length < 3) return false;
    return !TAKEN_USERNAMES.has(normalized);
  };

  const loginWithGoogle = async (idToken: string) => {
    setIsLoading(true);
    try {
      const response = await fetch(API_BASE_URL + "/api/users/google-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok) throw new Error("Sign-in failed");
      const { user: account, sessionToken } = await response.json();
      if (!account?.id) throw new Error("Missing account");
      if (account.isOnboarded) {
        if (!sessionToken) throw new Error("Missing session");
        localStorage.setItem(SESSION_KEY, sessionToken);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(account));
      }
      pendingToken.current = account.isOnboarded ? null : idToken;
      setUser(account);
    } finally {
      setIsLoading(false);
    }
  };

  const completeOnboarding = async (data: OnboardingPayload) => {
    setIsLoading(true);
    try {
      const response = await fetch(API_BASE_URL + "/api/users/onboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          username: data.username.trim().toLowerCase(),
          name: data.name.trim(),
          phone: data.phone?.trim(),
          bio: data.bio?.trim(),
          idToken: pendingToken.current,
        }),
        signal: AbortSignal.timeout(60000),
      });
      const result = await response.json();
      if (!response.ok || !result.user?.isOnboarded) {
        throw new Error(result.error || "Could not save profile. Please retry.");
      }
      if (!result.sessionToken) throw new Error("Please sign in again.");
      localStorage.setItem(SESSION_KEY, result.sessionToken);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(result.user));
      pendingToken.current = null;
      setUser(result.user);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = () => {
    revokeSession();
    pendingToken.current = null;
    setUser(null);
    localStorage.removeItem(STORAGE_KEY);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        loginWithGoogle,
        checkUsernameAvailable,
        completeOnboarding,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
