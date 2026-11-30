import React from 'react';
import loginBanner from '../../assets/login-banner.png';
import baLogo from '../../assets/BA.png';
import { useSignIn } from '@clerk/clerk-react';
import { ArrowLeft } from 'lucide-react';

interface LoginViewProps {
  onBackToLanding?: () => void;
}

type OAuthProviderStrategy = 'oauth_google' | 'oauth_microsoft';

function GoogleIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3a7.17 7.17 0 0 1-10.67-3.76H1.39v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.39 14.33a7.2 7.2 0 0 1 0-4.66V6.58H1.39a12 12 0 0 0 0 10.84l4-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.39 6.58l4 3.09A7.17 7.17 0 0 1 12 4.77Z"
      />
    </svg>
  );
}

function MicrosoftIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 21 21"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}

export const LoginView: React.FC<LoginViewProps> = ({ onBackToLanding }) => {
  const { signIn, isLoaded } = useSignIn();

  const handleOAuthLogin = (strategy: OAuthProviderStrategy) => {
    if (!isLoaded) return;
    signIn.authenticateWithRedirect({
      strategy,
      redirectUrl: '/sso-callback',
      redirectUrlComplete: '/',
    });
  };

  return (
    <>
      <style>{`
        .login-page {
          display: flex;
          width: 100%;
          min-height: 100dvh;
          margin: 0;
          padding: 0;
          font-family: 'Open Sans', sans-serif;
          background-color: #ffffff;
        }

        .login-banner {
          display: none;
        }

        .login-panel {
          flex: 1;
          width: 100%;
          background-color: #ffffff;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 24px 20px 32px;
          box-sizing: border-box;
        }

        .login-header {
          display: flex;
          justify-content: flex-start;
          margin-bottom: 24px;
        }

        .login-card {
          max-width: 440px;
          width: 100%;
          margin: 0 auto;
          background-color: #f8f9fa;
          border: 1px solid #e9ecef;
          border-radius: 12px;
          padding: 28px 22px;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.03);
          box-sizing: border-box;
        }

        .login-oauth-actions {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .login-oauth-button {
          width: 100%;
          padding: 11px 16px;
          font-family: inherit;
          font-size: 0.92rem;
          font-weight: 600;
          border-radius: 6px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
          transition: background-color 0.2s ease, border-color 0.2s ease, transform 0.15s ease;
        }

        .login-oauth-button:focus-visible {
          outline: 2px solid #087c89;
          outline-offset: 2px;
        }

        .login-oauth-button:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }

        .login-oauth-google {
          background-color: #ffde59;
          color: #1f2937;
          border: 1px solid #f0cd3e;
        }

        .login-oauth-google:hover:not(:disabled) {
          background-color: #f5d038;
        }

        .login-oauth-microsoft {
          background-color: #ffffff;
          color: #1f2937;
          border: 1px solid #cbd5e1;
        }

        .login-oauth-microsoft:hover:not(:disabled) {
          background-color: #f1f5f9;
          border-color: #94a3b8;
        }

        .login-header-logo {
          height: 40px;
          width: auto;
          object-fit: contain;
        }

        @media (max-width: 480px) {
          .login-panel {
            padding: 18px 16px 24px;
          }

          .login-header {
            align-items: center;
            gap: 10px;
            margin-bottom: 18px;
          }

          .login-header-logo {
            height: 32px;
          }

          .login-card {
            padding: 24px 18px;
          }

          .login-oauth-button {
            padding: 10px 12px;
            font-size: 0.88rem;
          }
        }

        @media (min-width: 992px) {
          .login-page {
            height: 100vh;
            overflow: hidden;
          }

          .login-banner {
            display: block;
            flex: 1;
            background-image: url(${loginBanner});
            background-size: cover;
            background-position: center;
            background-color: #e5edef;
          }

          .login-panel {
            padding: 40px 60px;
            overflow-y: auto;
          }

          .login-header {
            margin-bottom: 0;
          }

          .login-card {
            padding: 40px;
          }
        }
      `}</style>

      <div className="login-page">
        {/* Columna Izquierda: solo visible en escritorio (>= 992px) */}
        <div className="login-banner" aria-hidden="true" />

        {/* Columna Derecha / Vista principal en celular */}
        <div className="login-panel">
          <div className="login-header">
            {onBackToLanding && (
              <button
                type="button"
                onClick={onBackToLanding}
                className="login-back-button"
              >
                <ArrowLeft size={16} />
                Volver a VIA
              </button>
            )}
            <img
              src={baLogo}
              alt="Buenos Aires Ciudad"
              className="login-header-logo"
            />
          </div>

          <div className="login-card">
            {/* Títulos */}
            <h1
              style={{
                fontSize: '1.35rem',
                fontWeight: 'bold',
                textAlign: 'center',
                color: '#111827',
                margin: '0 0 6px 0',
              }}
            >
              Te damos la bienvenida a VIA
            </h1>
            <p
              style={{
                fontSize: '0.8rem',
                color: '#6b7280',
                textAlign: 'center',
                margin: '0 0 24px 0',
              }}
            >
              Visualización, Inclusión y Accesibilidad
            </p>

            <p
              style={{
                fontSize: '0.85rem',
                fontWeight: 600,
                color: '#374151',
                textAlign: 'center',
                margin: '0 0 14px 0',
              }}
            >
              Iniciá sesión con tu cuenta
            </p>

            {/* Botones OAuth (Conectados a Clerk: Google y Microsoft) */}
            <div className="login-oauth-actions">
              <button
                type="button"
                disabled={!isLoaded}
                onClick={() => handleOAuthLogin('oauth_google')}
                className="login-oauth-button login-oauth-google"
              >
                <GoogleIcon />
                Continuar con Google
              </button>

              <button
                type="button"
                disabled={!isLoaded}
                onClick={() => handleOAuthLogin('oauth_microsoft')}
                className="login-oauth-button login-oauth-microsoft"
              >
                <MicrosoftIcon />
                Continuar con Microsoft
              </button>
            </div>
          </div>

          <div />
        </div>
      </div>
    </>
  );
};

export default LoginView;