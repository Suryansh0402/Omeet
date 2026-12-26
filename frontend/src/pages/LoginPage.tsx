import React, { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";
import { useAuth } from "../context/AuthContext";
import { LogOut } from "lucide-react";
import OnboardingCard from "../components/auth/OnboardingCard";

export default function LoginPage() {
  const { user, isAuthenticated, loginWithGoogle, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<"signin" | "create">("signin");
  const [isLoading, setIsLoading] = useState(false);

  const [error, setError] = useState("");
  const from = location.state?.from;
  const destination = /^\/(?![\/\\])/.test(from?.pathname)
    ? { pathname: from.pathname, search: from.search, hash: from.hash }
    : "/";

  if (isAuthenticated && user?.isOnboarded) {
    return <Navigate to={destination} replace />;
  }

  return (
    <main className="signin-layout">
      <section className="signin-brand" aria-label="OMeet">
        <span className="brand-wordmark">OMeet</span>
        <p className="brand-title">A place for <br />your team.</p>
      </section>
      <section className="signin-form">
        <div className="auth-enter w-full max-w-md">
          {/* If user authenticated with Google but not yet onboarded, show the OnboardingCard */}
          {isAuthenticated && user && !user.isOnboarded ? (
            <div className="space-y-4">
              <OnboardingCard onSuccess={() => navigate(destination, { replace: true })} />
              <div className="text-center">
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex items-center gap-1.5 text-xs text-[#64748B] transition hover:text-[#1E293B]"
                >
                  <LogOut className="h-3 w-3" />
                  Cancel and use a different Google account
                </button>
              </div>
            </div>
          ) : (
            /* Main Auth Card */
            <div className="signin-card">
              {/* Tabbed Switcher: Sign In vs Create Account */}
              <div className="signin-tabs">
                <button
                  type="button"
                  aria-pressed={activeTab === "signin"}
                  disabled={isLoading}
                  onClick={() => { setError(""); setActiveTab("signin"); }}
                  className="signin-tab"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  aria-pressed={activeTab === "create"}
                  disabled={isLoading}
                  onClick={() => { setError(""); setActiveTab("create"); }}
                  className="signin-tab"
                >
                  Create account
                </button>
              </div>

              <div className="space-y-4">
                <div key={activeTab} className="auth-enter" aria-live="polite">
                  <h1 className="signin-heading">
                    {activeTab === "signin" ? "Welcome back" : "Create an account"}
                  </h1>
                  <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                    {activeTab === "signin"
                      ? "Sign in to open your workspace."
                      : "Use your Google account to join OMeet."}
                  </p>
                </div>

                <div className="flex min-h-10 justify-center items-center" aria-busy={isLoading}>
                  {isLoading ? <span role="status" className="text-sm text-slate-700">Connecting?</span> : (
                    <GoogleLogin
                      text={activeTab === "create" ? "signup_with" : "signin_with"}
                      onError={() => setError("Google sign-in failed. Please try again.")}
                      onSuccess={async ({ credential }) => {
                        setIsLoading(true);
                        setError("");
                        try {
                          if (!credential) throw new Error();
                          await loginWithGoogle(credential);
                        } catch {
                          setError("Could not connect to your workspace. Please try again.");
                        } finally {
                          setIsLoading(false);
                        }
                      }}
                    />
                  )}
                </div>
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

              </div>
            </div>
          )}

        </div>
      </section>
    </main>
  );
}
