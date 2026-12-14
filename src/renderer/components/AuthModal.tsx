import React, { useState } from 'react';
import { useDispatch } from 'react-redux';

import { applyAppConfigToStore } from '../services/appConfigModels';
import { setAuthCredentials } from '../services/authStorage';
import { configService } from '../services/config';
import { httpClient } from '../services/httpClient';
import { i18nService } from '../services/i18n';
import { fetchAndFilterOneApiChatModels } from '../services/oneapiModels';
import { setLoggedIn } from '../store/slices/authSlice';

interface AuthModalProps {
  isOpen: boolean;
  onSuccess: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onSuccess }) => {
  const dispatch = useDispatch();
  const [isLogin, setIsLogin] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [activeCode, setActiveCode] = useState('');
  
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState(i18nService.t('authProcessing'));
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoadingText(i18nService.t('authProcessing'));
    setLoading(true);

    try {
      if (!username.trim() || !password.trim()) {
        throw new Error(i18nService.t('authEnterAccountAndPassword'));
      }

      if (password.trim().length < 8) {
        throw new Error(i18nService.t('authPasswordMinLength'));
      }

      if (!isLogin && !activeCode.trim()) {
        throw new Error(i18nService.t('authActivationCodeRequired'));
      }

      if (!isLogin) {
        // 1. 注册逻辑
        const registerRes = await httpClient.admin.post<{ success: boolean; error?: string }>(
          '/api/register',
          {
            activeCode: activeCode.trim(),
            username: username.trim(),
            password: password.trim(),
          },
        );

        if (!registerRes.ok || !registerRes.data || !registerRes.data.success) {
          throw new Error(registerRes.data?.error || registerRes.error || i18nService.t('authActivationRegisterFailed'));
        }
      }

      // 2. 登录逻辑 (安全获取后端托管生成的对话令牌)
      const loginRes = await httpClient.admin.post<{
        success: boolean;
        data?: {
          id: number;
          token: string;
          session?: string;
          name?: string;
          quota?: number;
          role?: string;
          ownerUserId?: number;
        };
        error?: string;
      }>(
        '/api/client/login',
        {
          username: username.trim(),
          password: password.trim(),
        },
      );

      if (!loginRes.ok || !loginRes.data || !loginRes.data.success) {
        throw new Error(loginRes.data?.error || loginRes.error || i18nService.t('authLoginFailed'));
      }

      const userId = loginRes.data.data?.id;
      const apiKey = loginRes.data.data?.token; // 后端已代管生成好的完整明文 sk- 令牌
      const session = loginRes.data.data?.session || '';
      const role = loginRes.data.data?.role || 'individual';
      const ownerUserId = loginRes.data.data?.ownerUserId || userId;

      if (!userId || !apiKey) {
        throw new Error(i18nService.t('authMissingSessionToken'));
      }

      const formattedKey = apiKey.startsWith('sk-') ? apiKey : `sk-${apiKey}`;

      // 统一持久化至主进程 SQLite (SSOT)，内部自动清理历史残留的 localStorage 敏感凭据
      await setAuthCredentials({
        userId: String(userId),
        session: session || '',
        apiKey: formattedKey,
        role: String(role),
        ownerUserId: String(ownerUserId),
      });

      dispatch(setLoggedIn({
        user: {
          yid: String(userId),
          nickname: '',
          avatarUrl: null,
          accountMode: 'personal',
        },
        quota: null,
        ownerAccountKey: `heyclaw-${userId}`,
      }));

      // 登录三凭证已存入，给予积极正向反馈
      setLoadingText(i18nService.t('authLoginSuccessEntering'));

      // 异步触发模型拉取、配置更新与 VIP 刷新（此过程会触发主进程在 ~1 秒内将网关状态切为 starting）
      void (async () => {
        try {
          const currentConfig = configService.getConfig();
          const currentOneapi = (currentConfig.providers?.['oneapi'] || {}) as any;
          const oneapiBaseUrl = currentOneapi.baseUrl?.trim() || 'https://token.chaohui.ai/v1';

          let chatModels: any[] = [];
          let defaultChatModel = '';

          try {
            const modelRes = await fetchAndFilterOneApiChatModels(oneapiBaseUrl, formattedKey);
            if (modelRes.success) {
              chatModels = modelRes.chatModels;
              defaultChatModel = modelRes.defaultChatModel;
            }
          } catch (modelErr) {
            console.error('[AuthModal] Failed to fetch and sync models on login success:', modelErr);
          }

          await configService.updateConfig({
            providers: {
              ...currentConfig.providers,
              oneapi: {
                ...currentOneapi,
                apiKey: formattedKey,
                enabled: true,
                models: chatModels.length > 0 ? chatModels : (currentOneapi?.models || []),
                baseUrl: oneapiBaseUrl,
              }
            },
            model: {
              ...currentConfig.model,
              defaultModel: defaultChatModel || currentConfig.model?.defaultModel || '',
              defaultModelProvider: 'oneapi',
              availableModels: chatModels.length > 0 
                ? chatModels.map(m => ({ ...m, provider: m.provider || 'oneapi', providerKey: 'oneapi' }))
                : currentConfig.model?.availableModels,
            }
          });

          // 核心闭环：模型配置写入完成后，立即同步刷新 Redux Store 内存态，彻底消除时序竞争
          applyAppConfigToStore();
        } catch (postLoginErr) {
          console.error('[AuthModal] Post-login config or VIP sync error:', postLoginErr);
        }
      })();

      // 预留 2 秒缓冲时间：
      // 1. 给用户一个清晰友好的“登录成功”反馈状态；
      // 2. 恰好覆盖模型拉取(~600ms)和主进程下发配置(~300ms)的时间，确保主进程网关进入 starting 重启状态；
      // 3. 2 秒后关闭登录模态框时，主界面第一帧无缝呈现全屏 EngineStartupOverlay，绝不闪现主工作区
      await new Promise((resolve) => setTimeout(resolve, 2000));

      onSuccess();
    } catch (err: any) {
      console.error('[AuthModal] Auth flow error:', err);
      setErrorMsg(err.message || i18nService.t('authRequestErrorCheckNetwork'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background select-none">
      <div className="w-full max-w-sm p-8 bg-surface border border-[var(--hc-border-card)] rounded-[16px] shadow-[var(--hc-shadow-modal)] animate-in fade-in zoom-in-95 duration-200">
        
        {/* Title */}
        <div className="text-center mb-8">
          <h2 className="text-xl font-semibold text-foreground tracking-tight">
            {isLogin ? i18nService.t('authLoginTitle') : i18nService.t('authRegisterTitle')}
          </h2>
          <p className="text-xs text-secondary mt-1.5">
            {isLogin ? i18nService.t('authLoginSubtitle') : i18nService.t('authRegisterSubtitle')}
          </p>
        </div>

        {/* 表单 */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {!isLogin && (
            <div>
              <label className="block text-xs font-semibold text-secondary mb-1.5">
                {i18nService.t('authActivationCodeLabel')}
              </label>
              <input
                type="text"
                value={activeCode}
                onChange={(e) => setActiveCode(e.target.value)}
                placeholder={i18nService.t('authActivationCodePlaceholder')}
                disabled={loading}
                className="w-full px-3.5 py-2.5 text-sm bg-surface-raised/60 border border-[var(--hc-border-control)] rounded-[9px] text-foreground placeholder:text-tertiary focus:outline-none focus:border-primary focus:bg-surface transition-all"
                required
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-secondary mb-1.5">
              {i18nService.t('authAccountLabel')}
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={i18nService.t('authAccountPlaceholder')}
              disabled={loading}
              className="w-full px-3.5 py-2.5 text-sm bg-surface-raised/60 border border-[var(--hc-border-control)] rounded-[9px] text-foreground placeholder:text-tertiary focus:outline-none focus:border-primary focus:bg-surface transition-all"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-secondary mb-1.5 flex justify-between">
              <span>{i18nService.t('authPasswordLabel')}</span>
              <span className="text-[10px] text-tertiary font-normal">{i18nService.t('authPasswordLengthTip')}</span>
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={i18nService.t('authPasswordPlaceholder')}
                disabled={loading}
                className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-surface-raised/60 border border-[var(--hc-border-control)] rounded-[9px] text-foreground placeholder:text-tertiary focus:outline-none focus:border-primary focus:bg-surface transition-all"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-gray-400 hover:text-gray-600 transition-colors z-10 cursor-pointer"
                title={showPassword ? i18nService.t('authHidePassword') : i18nService.t('authShowPassword')}
              >
                {showPassword ? (
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                ) : (
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4l16 16" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 text-xs font-medium text-red-600 bg-red-50 rounded-xl border border-red-100 break-words">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 mt-4 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/95 active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none transition-all shadow-[0_4px_12px_rgba(59,130,246,0.15)]"
          >
            {loading ? loadingText : isLogin ? i18nService.t('authLoginButton') : i18nService.t('authRegisterAndLoginButton')}
          </button>
        </form>

        {/* Footer Navigation */}
        <div className="text-center mt-4">
          {isLogin ? (
            <button
              type="button"
              onClick={() => {
                setIsLogin(false);
                setErrorMsg('');
              }}
              className="text-xs text-gray-400 hover:text-primary transition-colors hover:underline font-medium"
            >
              {i18nService.t('authGoToRegister')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setIsLogin(true);
                setErrorMsg('');
              }}
              className="text-xs text-gray-400 hover:text-primary transition-colors hover:underline font-medium"
            >
              {i18nService.t('authGoToLogin')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
