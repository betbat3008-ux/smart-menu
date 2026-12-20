import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, Power, Save, Users, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  AccessibleCafeDto,
  AssignableStaffRole,
  HandoverCredentials,
  StaffMemberDto,
  StaffUser,
} from '../lib/types';
import { getTextDir, ONBOARDING_I18N, STAFF_AUTH_I18N, type LangCode } from '../shared/i18n';
import { HandoverPasswordBanner } from './HandoverPasswordBanner';

interface AdminStaffPanelProps {
  lang?: LangCode;
  staffToken: string;
  currentUser: StaffUser;
  accessibleCafes: AccessibleCafeDto[];
  onSessionRevoked?: () => void;
  handoverCredentials?: HandoverCredentials | null;
  onShowHandoverCredentials?: (creds: HandoverCredentials) => void;
  onDismissHandoverCredentials?: () => void;
}

export const AdminStaffPanel: React.FC<AdminStaffPanelProps> = ({
  lang = 'en',
  staffToken,
  currentUser,
  accessibleCafes,
  onSessionRevoked,
  handoverCredentials = null,
  onShowHandoverCredentials,
  onDismissHandoverCredentials,
}) => {
  const t = STAFF_AUTH_I18N[lang] ?? STAFF_AUTH_I18N.en;
  const ot = ONBOARDING_I18N[lang] ?? ONBOARDING_I18N.en;
  const textDir = getTextDir(lang);
  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';

  const [staffList, setStaffList] = useState<StaffMemberDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [filterCafeId, setFilterCafeId] = useState<string>(
    isSuperAdmin ? 'all' : (currentUser.restaurantId ?? '')
  );

  // Create form state
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<AssignableStaffRole>('KITCHEN');
  const [newCafeId, setNewCafeId] = useState<string>(
    currentUser.restaurantId ?? accessibleCafes[0]?.id ?? ''
  );
  const [creating, setCreating] = useState(false);

  // Edit state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [confirmResetUserId, setConfirmResetUserId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<AssignableStaffRole>('KITCHEN');
  const [editCafeId, setEditCafeId] = useState('');
  const [editNewPassword, setEditNewPassword] = useState('');

  useEffect(() => {
    if (!newCafeId && (currentUser.restaurantId || accessibleCafes[0]?.id)) {
      setNewCafeId(currentUser.restaurantId ?? accessibleCafes[0]?.id ?? '');
    }
  }, [currentUser.restaurantId, accessibleCafes, newCafeId]);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getStaffUsers(
        staffToken,
        isSuperAdmin ? filterCafeId : (currentUser.restaurantId ?? undefined)
      );
      setStaffList(res.staff);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && (err.code === 'TOKEN_REVOKED' || err.code === 'ACCOUNT_DISABLED')) {
        onSessionRevoked?.();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Failed to load staff users');
    } finally {
      setLoading(false);
    }
  }, [staffToken, isSuperAdmin, filterCafeId, currentUser.restaurantId, onSessionRevoked]);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim()) return;
    if (newPassword.length < 8) {
      setError(t.passwordMinLengthHint);
      return;
    }
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const targetCafeId = isSuperAdmin
        ? newCafeId || currentUser.restaurantId || accessibleCafes[0]?.id
        : currentUser.restaurantId ?? undefined;

      const res = await api.createStaffUser(staffToken, {
        name: newName.trim(),
        email: newEmail.trim(),
        password: newPassword,
        role: newRole,
        restaurantId: targetCafeId,
      });

      setNotice(t.staffCreatedNotice(res.staff.name, res.staff.email));
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('KITCHEN');
      await loadStaff();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && (err.code === 'TOKEN_REVOKED' || err.code === 'ACCOUNT_DISABLED')) {
        onSessionRevoked?.();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Failed to create staff user');
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (member: StaffMemberDto) => {
    setEditingUserId(member.id);
    setEditName(member.name);
    setEditEmail(member.email);
    setEditRole(
      member.role === 'ADMIN' || member.role === 'KITCHEN' || member.role === 'WAITER'
        ? member.role
        : 'ADMIN'
    );
    setEditCafeId(member.restaurantId ?? currentUser.restaurantId ?? accessibleCafes[0]?.id ?? '');
    setEditNewPassword('');
    setError(null);
    setNotice(null);
  };

  const handleSaveEdit = async (e: React.FormEvent, member: StaffMemberDto) => {
    e.preventDefault();
    if (!editName.trim() || !editEmail.trim()) return;
    if (editNewPassword && editNewPassword.length < 8) {
      setError(t.passwordMinLengthHint);
      return;
    }
    setBusyId(member.id);
    setError(null);
    setNotice(null);
    try {
      const payload: Parameters<typeof api.updateStaffUser>[2] = {
        name: editName.trim(),
        email: editEmail.trim(),
      };
      if (member.role !== 'SUPER_ADMIN') {
        payload.role = editRole;
        if (isSuperAdmin && editCafeId) {
          payload.restaurantId = editCafeId;
        }
      }
      if (editNewPassword) {
        payload.newPassword = editNewPassword;
      }

      const res = await api.updateStaffUser(staffToken, member.id, payload);
      setStaffList((prev) => prev.map((m) => (m.id === member.id ? res.staff : m)));
      setEditingUserId(null);
      setEditNewPassword('');
      setNotice(t.staffUpdatedNotice(res.staff.name));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && (err.code === 'TOKEN_REVOKED' || err.code === 'ACCOUNT_DISABLED')) {
        onSessionRevoked?.();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Failed to update staff user');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (member: StaffMemberDto) => {
    const nextIsActive = !member.isActive;
    setBusyId(member.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateStaffUser(staffToken, member.id, { isActive: nextIsActive });
      setStaffList((prev) => prev.map((m) => (m.id === member.id ? res.staff : m)));
      setNotice(
        res.staff.isActive
          ? t.staffEnabledNotice(res.staff.name)
          : t.staffDisabledNotice(res.staff.name)
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && (err.code === 'TOKEN_REVOKED' || err.code === 'ACCOUNT_DISABLED')) {
        onSessionRevoked?.();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Failed to update account status');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetCafeAdminToDefault = async (member: StaffMemberDto) => {
    if (!member.restaurantId) return;
    setBusyId(member.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.resetCafeAdminPassword(staffToken, member.restaurantId);
      setConfirmResetUserId(null);
      setNotice(ot.resetAdminPasswordNotice(res.adminEmail));
      onShowHandoverCredentials?.({
        cafeName: res.cafe.name,
        adminName: res.adminName,
        adminEmail: res.adminEmail,
        temporaryPassword: res.temporaryPassword,
      });
      await loadStaff();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && (err.code === 'TOKEN_REVOKED' || err.code === 'ACCOUNT_DISABLED')) {
        onSessionRevoked?.();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Failed to reset café admin password');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      dir={textDir}
      lang={lang}
      data-testid="admin-staff-management"
      className="mt-6 space-y-6 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:p-6"
    >
      <div className="flex flex-col justify-between gap-4 border-b border-[#E6E3DC] pb-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#14532D]" />
            <h2 className="text-base font-bold text-[#18181B]">{t.staffPanelTitle}</h2>
          </div>
          <p className="mt-1 text-xs text-[#57534E]">{t.staffPanelSubtitle}</p>
        </div>

        {isSuperAdmin && accessibleCafes.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="staff-cafe-filter" className="text-xs font-semibold text-[#57534E]">
              {t.filterCafeLabel}:
            </label>
            <select
              id="staff-cafe-filter"
              data-testid="staff-cafe-filter"
              value={filterCafeId}
              onChange={(e) => setFilterCafeId(e.target.value)}
              className="rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none"
            >
              <option value="all">{t.allCafesOption}</option>
              {accessibleCafes.map((cafe) => (
                <option key={cafe.id} value={cafe.id}>
                  {cafe.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {isSuperAdmin && handoverCredentials && onDismissHandoverCredentials && (
        <HandoverPasswordBanner
          lang={lang}
          credentials={handoverCredentials}
          onDismiss={onDismissHandoverCredentials}
        />
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-4 py-3 text-sm text-[#B91C1C]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-lg border border-[#14532D]/25 bg-[#14532D]/5 px-4 py-3 text-sm font-medium text-[#14532D]"
        >
          {notice}
        </div>
      )}

      {/* Create Staff Account Form */}
      <form
        onSubmit={handleCreateUser}
        data-testid="create-staff-form"
        className="rounded-xl border border-[#E6E3DC] bg-[#F8F7F4] p-4 sm:p-5"
      >
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#18181B]">
          {t.addStaffTitle}
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="create-staff-name" className="block text-[11px] font-semibold text-[#18181B]">
              {t.fieldName}
            </label>
            <input
              id="create-staff-name"
              data-testid="create-staff-name"
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t.placeholderName}
              className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="create-staff-email" className="block text-[11px] font-semibold text-[#18181B]">
              {t.fieldEmail}
            </label>
            <input
              id="create-staff-email"
              data-testid="create-staff-email"
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder={t.placeholderEmail}
              className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="create-staff-password" className="block text-[11px] font-semibold text-[#18181B]">
              {t.fieldPassword}
            </label>
            <input
              id="create-staff-password"
              data-testid="create-staff-password"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t.placeholderPassword}
              className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="create-staff-role" className="block text-[11px] font-semibold text-[#18181B]">
              {t.fieldRole}
            </label>
            <select
              id="create-staff-role"
              data-testid="create-staff-role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as AssignableStaffRole)}
              className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none"
            >
              <option value="ADMIN">{t.roleLabels.ADMIN}</option>
              <option value="KITCHEN">{t.roleLabels.KITCHEN}</option>
              <option value="WAITER">{t.roleLabels.WAITER}</option>
            </select>
          </div>

          <div>
            <label htmlFor="create-staff-cafe" className="block text-[11px] font-semibold text-[#18181B]">
              {t.fieldCafe}
            </label>
            {isSuperAdmin ? (
              <select
                id="create-staff-cafe"
                data-testid="create-staff-cafe"
                value={newCafeId}
                onChange={(e) => setNewCafeId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none"
              >
                {accessibleCafes.map((cafe) => (
                  <option key={cafe.id} value={cafe.id}>
                    {cafe.name}
                  </option>
                ))}
              </select>
            ) : (
              <div
                id="create-staff-cafe"
                className="mt-1 rounded-lg border border-[#E6E3DC] bg-[#EFECE6] px-3 py-2 text-xs font-semibold text-[#57534E]"
              >
                {currentUser.restaurantName || 'Current Café'}
              </div>
            )}
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            data-testid="create-staff-submit"
            disabled={creating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" />
            {creating ? t.creatingStaffBtn : t.createStaffBtn}
          </button>
        </div>
      </form>

      {/* Staff List Table */}
      {loading ? (
        <div className="space-y-3">
          <div className="h-12 animate-pulse rounded-lg bg-[#F8F7F4]" />
          <div className="h-12 animate-pulse rounded-lg bg-[#F8F7F4]" />
        </div>
      ) : staffList.length === 0 ? (
        <p className="py-8 text-center text-sm text-[#57534E]">{t.noStaffFound}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm">
            <thead>
              <tr className="border-b border-[#E6E3DC] text-xs text-[#57534E]">
                <th className="py-2 font-medium">{t.colStaffMember}</th>
                <th className="py-2 font-medium">{t.colEmail}</th>
                <th className="py-2 font-medium">{t.colRole}</th>
                <th className="py-2 font-medium">{t.colCafe}</th>
                <th className="py-2 font-medium">{t.colStatus}</th>
                <th className="py-2 text-end font-medium">{t.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EDE6]">
              {staffList.map((member) => {
                const isSelf = member.id === currentUser.id;
                const isEditing = editingUserId === member.id;
                const roleLabel =
                  t.roleLabels[member.role as keyof typeof t.roleLabels] ?? member.role;
                const canEditTarget = member.role !== 'SUPER_ADMIN' || isSuperAdmin;
                const canDisableTarget = !isSelf && member.role !== 'SUPER_ADMIN';

                return (
                  <React.Fragment key={member.id}>
                    <tr data-testid={`staff-row-${member.email}`}>
                      <td className="py-3 font-semibold text-[#18181B]">
                        <span>{member.name}</span>
                        {isSelf && (
                          <span className="ms-2 rounded bg-[#14532D]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#14532D]">
                            {t.selfAccountBadge}
                          </span>
                        )}
                      </td>
                      <td dir="ltr" className="py-3 font-mono text-xs text-[#57534E]">
                        {member.email}
                      </td>
                      <td className="py-3 text-xs font-semibold text-[#18181B]">
                        {roleLabel}
                      </td>
                      <td className="py-3 text-xs text-[#57534E]">
                        {member.restaurantName ?? t.allCafesOption}
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold ${
                              member.isActive
                                ? 'bg-[#15803D]/15 text-[#15803D]'
                                : 'bg-[#DC2626]/15 text-[#B91C1C]'
                            }`}
                          >
                            {member.isActive ? t.statusActive : t.statusDisabled}
                          </span>
                          {member.isActive && member.mustChangePassword && (
                            <span
                              data-testid={`staff-pending-pw-${member.email}`}
                              className="inline-block rounded border border-[#F59E0B]/40 bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-bold text-[#92400E]"
                            >
                              {t.pendingFirstLoginBadge}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 text-end">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          {isSuperAdmin && member.role === 'ADMIN' && member.restaurantId && (
                            <button
                              type="button"
                              data-testid={`staff-reset-default-${member.email}`}
                              disabled={busyId === member.id}
                              onClick={() =>
                                setConfirmResetUserId((prev) => (prev === member.id ? null : member.id))
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[#B45309]/35 bg-white px-2.5 py-1 text-xs font-semibold text-[#92400E] hover:bg-[#FFFBEB] disabled:opacity-50"
                            >
                              <KeyRound className="h-3 w-3" />
                              {t.resetToDefaultBtn}
                            </button>
                          )}
                          {canEditTarget && (
                            <button
                              type="button"
                              data-testid={`staff-edit-${member.email}`}
                              onClick={() => (isEditing ? setEditingUserId(null) : startEdit(member))}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                            >
                              {isEditing ? <X className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                              {isEditing ? t.cancelBtn : t.editBtn}
                            </button>
                          )}
                          {canDisableTarget && (
                            <button
                              type="button"
                              data-testid={`staff-toggle-${member.email}`}
                              disabled={busyId === member.id}
                              onClick={() => handleToggleActive(member)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${
                                member.isActive
                                  ? 'border-[#DC2626]/30 text-[#B91C1C] hover:bg-[#DC2626]/5'
                                  : 'border-[#14532D]/30 text-[#14532D] hover:bg-[#14532D]/5'
                              }`}
                            >
                              <Power className="h-3 w-3" />
                              {member.isActive ? t.disableBtn : t.enableBtn}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {confirmResetUserId === member.id && member.restaurantId && (
                      <tr className="bg-[#FFFBEB]">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
                            <p className="text-xs font-medium text-[#78350F]">
                              {ot.confirmResetAdminPassword(member.email)}
                            </p>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                data-testid={`staff-confirm-reset-default-${member.email}`}
                                disabled={busyId === member.id}
                                onClick={() => handleResetCafeAdminToDefault(member)}
                                className="rounded-lg bg-[#B45309] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#92400E] disabled:opacity-60"
                              >
                                {busyId === member.id ? ot.resettingPasswordBtn : ot.confirmResetBtn}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === member.id}
                                onClick={() => setConfirmResetUserId(null)}
                                className="rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#EFECE6]"
                              >
                                {t.cancelBtn}
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {isEditing && (
                      <tr className="bg-[#F8F7F4]">
                        <td colSpan={6} className="p-4">
                          <form
                            onSubmit={(e) => handleSaveEdit(e, member)}
                            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
                          >
                            <div>
                              <label className="block text-[11px] font-semibold text-[#18181B]">
                                {t.fieldName}
                              </label>
                              <input
                                type="text"
                                required
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#18181B]">
                                {t.fieldEmail}
                              </label>
                              <input
                                type="email"
                                required
                                value={editEmail}
                                onChange={(e) => setEditEmail(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            {member.role !== 'SUPER_ADMIN' && (
                              <div>
                                <label className="block text-[11px] font-semibold text-[#18181B]">
                                  {t.fieldRole}
                                </label>
                                <select
                                  value={editRole}
                                  onChange={(e) => setEditRole(e.target.value as AssignableStaffRole)}
                                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold"
                                >
                                  <option value="ADMIN">{t.roleLabels.ADMIN}</option>
                                  <option value="KITCHEN">{t.roleLabels.KITCHEN}</option>
                                  <option value="WAITER">{t.roleLabels.WAITER}</option>
                                </select>
                              </div>
                            )}
                            {isSuperAdmin && member.role !== 'SUPER_ADMIN' && (
                              <div>
                                <label className="block text-[11px] font-semibold text-[#18181B]">
                                  {t.fieldCafe}
                                </label>
                                <select
                                  value={editCafeId}
                                  onChange={(e) => setEditCafeId(e.target.value)}
                                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold"
                                >
                                  {accessibleCafes.map((cafe) => (
                                    <option key={cafe.id} value={cafe.id}>
                                      {cafe.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                            <div>
                              <label className="block text-[11px] font-semibold text-[#18181B]">
                                {t.newPasswordOptionalLabel}
                              </label>
                              <input
                                type="password"
                                minLength={8}
                                value={editNewPassword}
                                onChange={(e) => setEditNewPassword(e.target.value)}
                                placeholder={t.newPasswordPlaceholder}
                                className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-5">
                              <button
                                type="submit"
                                disabled={busyId === member.id}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-60"
                              >
                                <Save className="h-3.5 w-3.5" />
                                {busyId === member.id ? t.savingBtn : t.saveBtn}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUserId(null)}
                                className="rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#EFECE6]"
                              >
                                {t.cancelBtn}
                              </button>
                            </div>
                          </form>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
