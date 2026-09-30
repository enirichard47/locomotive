import { Link, NavLink, useLocation } from "react-router-dom";
import ConnectWallet from "./ConnectWallet";
import ThemeToggle from "./ThemeToggle";
import { useWallet } from "@/contexts/WalletContext";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { getAdminSupportConversations } from "@/lib/support";
import { subscribeToAdminInbox } from "@/lib/support-realtime";

export default function AdminHeader() {
  const { walletAddress, isAdmin } = useWallet();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [unreadSupportCount, setUnreadSupportCount] = useState(0);
  const location = useLocation();

  useEffect(() => {
    if (!isAdmin) {
      setUnreadSupportCount(0);
      return;
    }

    let mounted = true;

    const refreshUnread = () => {
      getAdminSupportConversations({})
        .then(({ conversations }) => {
          if (!mounted) return;
          setUnreadSupportCount(conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0));
        })
        .catch(() => {
          if (mounted) setUnreadSupportCount(0);
        });
    };

    refreshUnread();

    // Re-sync from the server on every navigation (e.g. after opening a
    // conversation on /admin/support marks its messages read) rather than
    // trying to track exact per-message read state locally.
    const unsubscribeRealtime = subscribeToAdminInbox(() => refreshUnread());

    return () => {
      mounted = false;
      unsubscribeRealtime();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, location.pathname]);

  const navLinkClasses = ({ isActive }: { isActive: boolean }) =>
    `relative py-1 text-xs uppercase tracking-[0.2em] font-bold transition-all duration-300 hover:text-[hsl(var(--primary))] ${
      isActive
        ? "text-[hsl(var(--primary))]"
        : "text-[hsl(var(--muted-foreground))]"
    }`;

  return (
    <header className="sticky top-0 z-50">
      {/* Elegant Admin Announcement Bar */}
      <div className="bg-black text-white py-2.5 px-4 text-center border-b border-white/10">
        <p className="text-[9px] uppercase tracking-[0.5em] font-bold animate-pulse-slow">
          Admin Control Studio — Authorized Personnel Only
        </p>
      </div>

      <div className="bg-[hsl(var(--background))]/85 backdrop-blur-md border-b border-[hsl(var(--border))]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-20">
            {/* Logo & Branding */}
            <Link to="/admin" className="flex items-center gap-3 group">
              <span className="font-serif text-2xl tracking-tight text-[hsl(var(--foreground))] transition-colors group-hover:text-[hsl(var(--primary))]">
                LOCOMOTIVE
              </span>
              <div className="h-5 w-[1px] bg-[hsl(var(--border))] hidden sm:block" />
              <span className="text-[9px] font-bold uppercase tracking-[0.3em] text-[hsl(var(--primary))] hidden sm:inline">
                Control Studio
              </span>
            </Link>

            {/* Desktop Navigation */}
            <nav className="hidden md:flex items-center gap-10">
              <NavLink to="/admin" end className={navLinkClasses}>
                Dashboard
              </NavLink>
              <NavLink to="/admin/collections" className={navLinkClasses}>
                Collections
              </NavLink>
              <NavLink to="/admin/orders" className={navLinkClasses}>
                Orders
              </NavLink>
              <NavLink to="/admin/custom-orders" className={navLinkClasses}>
                Custom Orders
              </NavLink>
              <NavLink to="/admin/support" className={(props) => `relative ${navLinkClasses(props)}`}>
                Support
                {unreadSupportCount > 0 && (
                  <span className="absolute -top-2.5 -right-3 inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] text-[8px] font-bold">
                    {unreadSupportCount > 99 ? "99+" : unreadSupportCount}
                  </span>
                )}
              </NavLink>
            </nav>

            {/* Connect Wallet Button - Desktop */}
            <div className="hidden md:flex items-center gap-3">
              <ThemeToggle />
              <ConnectWallet />
            </div>

            {/* Mobile Menu Button */}
            <div className="md:hidden flex items-center gap-2">
              <ThemeToggle />
              <button
                className="p-2 rounded-xl text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))] transition-colors"
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                aria-label="Toggle menu"
              >
                {isMenuOpen ? (
                  <X className="w-6 h-6" />
                ) : (
                  <Menu className="w-6 h-6" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Navigation */}
        {isMenuOpen && (
          <nav className="md:hidden bg-[hsl(var(--background))] border-t border-[hsl(var(--border))] py-6 px-4 animate-in fade-in slide-in-from-top-4">
            <div className="flex flex-col gap-5 items-center text-center">
              <NavLink
                to="/admin"
                end
                className={navLinkClasses}
                onClick={() => setIsMenuOpen(false)}
              >
                Dashboard
              </NavLink>
              <NavLink
                to="/admin/collections"
                className={navLinkClasses}
                onClick={() => setIsMenuOpen(false)}
              >
                Collections
              </NavLink>
              <NavLink
                to="/admin/orders"
                className={navLinkClasses}
                onClick={() => setIsMenuOpen(false)}
              >
                Orders
              </NavLink>
              <NavLink
                to="/admin/custom-orders"
                className={navLinkClasses}
                onClick={() => setIsMenuOpen(false)}
              >
                Custom Orders
              </NavLink>
              <NavLink
                to="/admin/support"
                className={(props) => `relative inline-block ${navLinkClasses(props)}`}
                onClick={() => setIsMenuOpen(false)}
              >
                Support
                {unreadSupportCount > 0 && (
                  <span className="absolute -top-2.5 -right-4 inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] text-[8px] font-bold">
                    {unreadSupportCount > 99 ? "99+" : unreadSupportCount}
                  </span>
                )}
              </NavLink>
              <div className="pt-4 border-t border-[hsl(var(--border))] w-full flex justify-center">
                <ConnectWallet />
              </div>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}

