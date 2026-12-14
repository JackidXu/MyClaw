import React, { useState } from 'react';

import { logoutAndDeactivate } from '../services/authStorage';
import { httpClient } from '../services/httpClient';
import { i18nService } from '../services/i18n';

interface PasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const PasswordModal: React.FC<PasswordModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!oldPassword.trim()) {
      setErrorMsg(i18nService.t('passwordEnterOldPassword'));
      return;
    }

    if (newPassword.length < 8) {
      setErrorMsg(i18nService.t('passwordMinLength'));
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg(i18nService.t('passwordMismatch'));
      return;
    }

    setLoading(true);

    try {
      // 通过管理后台代理修改密码 (httpClient 自动由主进程注入 Authorization)
      const res = await httpClient.admin.post<{
        success: boolean;
        message?: string;
        error?: string;
      }>('/api/client/change-password', {
        oldPassword: oldPassword.trim(),
        newPassword: newPassword.trim(),
      });

      if (!res.ok || !res.data || !res.data.success) {
        throw new Error(res.data?.error || res.data?.message || i18nService.t('passwordChangeFailedCheck'));
      }

      // 修改成功后的处理：清除缓存并引导退出登录
      logoutAndDeactivate({ toastMessage: i18nService.t('passwordChangeSuccessToast') });

      onSuccess();
    } catch (err: any) {
      console.error('[PasswordModal] Update password error:', err);
      setErrorMsg(err.message || i18nService.t('passwordChangeFailedRetry'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] select-none">
      <div className="w-full max-w-sm p-8 bg-surface border border-[var(--hc-border-card)] rounded-[16px] shadow-[var(--hc-shadow-modal)] animate-in fade-in zoom-in-95 duration-200">
        <h3 className="text-sm font-semibold text-foreground mb-6">{i18nService.t('passwordModalTitle')}</h3>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-secondary mb-1.5">
              {i18nService.t('passwordOldLabel')}
            </label>
            <input
              type="password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              placeholder={i18nService.t('passwordOldPlaceholder')}
              disabled={loading}
              className="w-full px-3.5 py-2.5 text-sm bg-surface-raised/60 border border-[var(--hc-border-control)] rounded-[9px] text-foreground placeholder:text-tertiary focus:outline-none focus:border-primary focus:bg-surface transition-all"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-secondary mb-1.5">
              {i18nService.t('passwordNewLabel')}
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={i18nService.t('passwordNewPlaceholder')}
              disabled={loading}
              className="w-full px-3.5 py-2.5 text-sm bg-surface-raised/60 border border-[var(--hc-border-control)] rounded-[9px] text-foreground placeholder:text-tertiary focus:outline-none focus:border-primary focus:bg-surface transition-all"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-secondary mb-1.5">
              {i18nService.t('passwordConfirmLabel')}
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder={i18nService.t('passwordConfirmPlaceholder')}
              disabled={loading}
              className="w-full px-3.5 py-2.5 text-sm bg-surface-raised/60 border border-[var(--hc-border-control)] rounded-[9px] text-foreground placeholder:text-tertiary focus:outline-none focus:border-primary focus:bg-surface transition-all"
              required
            />
          </div>

          {errorMsg && (
            <div className="p-2.5 text-xs font-medium text-destructive bg-destructive/10 rounded-xl border border-destructive/20 break-words">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2.5 text-xs font-semibold text-gray-500 bg-gray-100 hover:bg-gray-200/80 rounded-xl active:scale-[0.98] transition-all"
            >
              {i18nService.t('cancel')}
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-primary hover:bg-primary/95 rounded-xl active:scale-[0.98] transition-all"
            >
              {loading ? i18nService.t('passwordChanging') : i18nService.t('passwordConfirmChange')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
