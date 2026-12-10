import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  FolderTree,
  Boxes,
  ShoppingBag,
  Truck,
  Banknote,
  Wallet,
  Users,
  UserCheck,
  Menu,
  X,
  LogOut
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/orders', label: 'Orders & Dispatch', icon: ShoppingBag },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/categories', label: 'Categories', icon: FolderTree },
  { to: '/inventory', label: 'Inventory', icon: Boxes },
  { to: '/delivery-partners', label: 'Delivery Partners', icon: Truck },
  { to: '/cod-reconciliation', label: 'COD Deposits', icon: Banknote },
  { to: '/payouts', label: 'Partner Payouts', icon: Wallet },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/profile', label: 'Profile & Audit', icon: UserCheck }
];

export function AdminLayout() {
  const { admin, logout } = useAuth();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white border-r border-slate-200 w-64 p-4">
      <div>
        <div className="flex items-center justify-between px-2 pb-5 border-b border-slate-100">
          <div>
            <span className="text-lg font-bold text-emerald-700">FreshBasket</span>
            <p className="text-xs text-slate-500">Admin Console</p>
          </div>
          <button
            type="button"
            className="lg:hidden rounded-lg p-1 text-slate-500 hover:bg-slate-100"
            onClick={() => setDrawerOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="mt-4 space-y-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setDrawerOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-emerald-50 text-emerald-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t border-slate-100 pt-4">
        <div className="px-2 mb-3">
          <p className="text-sm font-semibold text-slate-800 truncate">{admin?.name}</p>
          <p className="text-xs text-slate-500 truncate">{admin?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden lg:block shrink-0">{sidebarContent}</aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-10">{sidebarContent}</div>
        </div>
      )}

      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:px-8">
          <button
            type="button"
            className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold text-slate-700 lg:hidden">FreshBasket Admin</span>
          <div className="hidden lg:block text-xs text-slate-500">
            Role: <span className="font-semibold text-emerald-700 uppercase">{admin?.role}</span>
          </div>
          <div className="text-xs text-slate-500">IST Reporting (Asia/Kolkata)</div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
