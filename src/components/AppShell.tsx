import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MembershipInfo } from '../lib/api';
import { PWAInstallButton } from './PWAControls';
import { TENANT_STATUS_META } from '../lib/format';
import {
  ChevronDown,
  LogOut,
  Menu,
  X,
} from 'lucide-react';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  phaseNote?: string;
}

interface AppShellProps {
  user: { email: string; displayName: string };
  memberships: MembershipInfo[];
  activeMembership: MembershipInfo;
  onSelectMembership: (m: MembershipInfo) => void;
  navItems: NavItem[];
  secondaryNavItems?: NavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  onSignOut: () => void;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  user,
  memberships,
  activeMembership,
  onSelectMembership,
  navItems,
  secondaryNavItems = [],
  activeTab,
  onSelectTab,
  onSignOut,
  headerActions,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const portalLabel =
    activeMembership.portal === 'owner'
      ? 'SaaS Owner Portal'
      : activeMembership.portal === 'backoffice'
        ? 'School Backoffice'
        : activeMembership.portal === 'teacher'
          ? 'Teacher Portal'
          : activeMembership.portal === 'student'
            ? 'Student Portal'
            : 'Parent Portal';

  const activeNavObj =
    navItems.find((n) => n.id === activeTab) ?? secondaryNavItems.find((n) => n.id === activeTab);

  const tenantStatusInfo = activeMembership.tenantStatus
    ? TENANT_STATUS_META[activeMembership.tenantStatus]
    : null;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-[#E3EAF2]">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#EEF2F7]">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/icon.svg" alt="SekolahHub" className="h-7 w-7 rounded-lg shrink-0" />
          <div className="min-w-0">
            <p className="font-['Plus_Jakarta_Sans'] text-base font-bold text-[#172438] truncate">
              SekolahHub
            </p>
            <p className="text-[11px] font-medium text-[#55657B] truncate">{portalLabel}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden rounded-md p-1.5 text-[#55657B] hover:bg-[#F3F6FA]"
          aria-label="Tutup menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Active Tenant / Role Info */}
      <div className="px-4 py-3 border-b border-[#EEF2F7] bg-[#FAFCFE]">
        <p className="text-xs font-semibold text-[#172438] truncate">
          {activeMembership.tenantName ?? 'Platform SekolahHub'}
        </p>
        <p className="mt-0.5 text-xs text-[#55657B] truncate">
          {activeMembership.roleDisplayName}
          {activeMembership.tenantJenjang ? ` · ${activeMembership.tenantJenjang}` : ''}
        </p>
        {tenantStatusInfo && activeMembership.tenantStatus !== 'active' && (
          <p className={`mt-1 text-[11px] font-medium ${tenantStatusInfo.colorClass}`}>
            Status: {tenantStatusInfo.label}
          </p>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const isActive = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors text-left ${
                isActive
                  ? 'bg-[#EAF5F9] text-[#135D7A]'
                  : 'text-[#4B5B70] hover:bg-[#F3F6FA] hover:text-[#172438]'
              }`}
            >
              <span className="shrink-0 opacity-85">{item.icon}</span>
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        {secondaryNavItems.length > 0 && (
          <div className="pt-4 mt-4 border-t border-[#EEF2F7]">
            <p className="px-3 pb-2 text-[11px] font-semibold text-[#7C8B9E]">
              Fase Lanjutan (Roadmap)
            </p>
            <div className="space-y-1">
              {secondaryNavItems.map((item) => {
                const isActive = item.id === activeTab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-colors text-left ${
                      isActive
                        ? 'bg-[#EAF5F9] text-[#135D7A] font-medium'
                        : 'text-[#6B7C93] hover:bg-[#F3F6FA] hover:text-[#172438]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span className="shrink-0 opacity-75">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.phaseNote && (
                      <span className="text-[11px] text-[#8B9BB0] shrink-0">{item.phaseNote}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {/* Account Footer */}
      <div className="border-t border-[#EEF2F7] px-4 py-3">
        <p className="text-xs font-medium text-[#172438] truncate">{user.displayName}</p>
        <p className="text-[11px] text-[#64748B] truncate">{user.email}</p>
        <button
          type="button"
          onClick={onSignOut}
          className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#55657B] hover:text-[#C43E4B] transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
          Keluar Akun
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F9FC] text-[#172438] flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ x: -288 }}
              animate={{ x: 0 }}
              exit={{ x: -288 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="relative z-10 w-72 max-w-[85vw] h-full shadow-xl"
            >
              {sidebarContent}
            </motion.div>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="flex-1 bg-[#172438]/35"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Context Header */}
        <header className="no-print sticky top-0 z-30 border-b border-[#E3EAF2] bg-white/95 backdrop-blur-xs">
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden rounded-lg p-2 text-[#4B5B70] hover:bg-[#F3F6FA]"
                aria-label="Buka menu navigasi"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <p className="text-xs text-[#64748B] truncate">
                  {activeMembership.tenantName ?? 'Platform SekolahHub'} / {portalLabel}
                </p>
                <h1 className="text-base sm:text-lg font-bold text-[#172438] truncate">
                  {activeNavObj?.label ?? 'Ringkasan'}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {headerActions}
              <PWAInstallButton />

              {/* Multi-Role / Multi-Tenant Switcher */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setSwitcherOpen((prev) => !prev)}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#D4DFEC] bg-white px-3 py-1.5 text-xs font-medium text-[#172438] hover:bg-[#F3F6FA] transition-colors whitespace-nowrap max-w-[230px]"
                >
                  <span className="truncate">{activeMembership.roleDisplayName}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#55657B] shrink-0" />
                </button>

                <AnimatePresence>
                  {switcherOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setSwitcherOpen(false)}
                        aria-hidden="true"
                      />
                      <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: -4 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: -4 }}
                        transition={{ duration: 0.16, ease: 'easeOut' }}
                        className="absolute right-0 mt-2 z-50 w-80 max-w-[90vw] origin-top-right rounded-xl border border-[#E3EAF2] bg-white p-2 shadow-lg"
                      >
                        <div className="px-2.5 py-2 border-b border-[#EEF2F7]">
                          <p className="text-xs font-semibold text-[#172438]">Ganti Peran & Tenant</p>
                          <p className="text-[11px] text-[#64748B]">
                            Satu akun multi-role · Otorisasi diperiksa di server
                          </p>
                        </div>
                        <div className="mt-1 max-h-80 overflow-y-auto space-y-0.5">
                          {memberships.map((m) => {
                            const selected = m.id === activeMembership.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  onSelectMembership(m);
                                  setSwitcherOpen(false);
                                }}
                                className={`w-full rounded-lg px-2.5 py-2 text-left transition-colors ${
                                  selected
                                    ? 'bg-[#EAF5F9] text-[#135D7A]'
                                    : 'hover:bg-[#F3F6FA] text-[#172438]'
                                }`}
                              >
                                <p className="text-xs font-semibold truncate">{m.roleDisplayName}</p>
                                <p className="text-[11px] text-[#55657B] truncate">
                                  {m.label}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </header>

        {/* Read-Only Tenant Banner if applicable */}
        {activeMembership.tenantStatus === 'read_only' && (
          <div className="border-b border-[#F1D2A2] bg-[#FFF8EB] px-6 py-2.5 text-xs font-medium text-[#9A5B13]">
            Mode Baca-Saja (Read-Only): Masa langganan sekolah ini telah berakhir. Seluruh data lama tetap aman dan dapat diekspor, namun penambahan atau perubahan data ditangguhkan hingga reaktivasi.
          </div>
        )}

        {/* Main Viewport */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <motion.div
            key={`${activeMembership.id}-${activeTab}`}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
};
