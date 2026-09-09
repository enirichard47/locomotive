import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, Compass } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { useWallet } from "@/contexts/WalletContext";

export default function NotFound() {
  const location = useLocation();
  const { isConnected, isAdmin } = useWallet();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname,
    );
  }, [location.pathname]);

  const homeHref = isConnected ? (isAdmin ? "/admin" : "/dashboard") : "/";
  const homeLabel = isConnected ? (isAdmin ? "Admin Dashboard" : "Dashboard") : "Home";

  return (
    <div className="min-h-screen flex flex-col bg-[hsl(var(--background))]">
      <Header />

      <main className="flex-1 flex items-center justify-center px-4 py-32">
        <div className="text-center max-w-md">
          <div className="w-16 h-16 mx-auto mb-8 rounded-2xl bg-[hsl(var(--primary))]/10 flex items-center justify-center text-[hsl(var(--primary))] border border-[hsl(var(--primary))]/20">
            <Compass className="w-7 h-7" />
          </div>
          <span className="text-[10px] font-bold uppercase tracking-[0.4em] text-[hsl(var(--primary))] block mb-4">
            404 — Off The Map
          </span>
          <h1 className="font-serif text-4xl sm:text-5xl text-[hsl(var(--foreground))] mb-4">
            Page not <span className="italic font-light text-[hsl(var(--primary))]">found</span>
          </h1>
          <p className="text-[hsl(var(--muted-foreground))] mb-10 leading-relaxed">
            The page you're looking for doesn't exist, or may have moved.
          </p>
          <Link
            to={homeHref}
            className="inline-flex items-center gap-2 px-8 py-3.5 bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] font-medium rounded-xl hover:opacity-90 transition-all duration-300 shadow-sm"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to {homeLabel}
          </Link>
        </div>
      </main>

      <Footer />
    </div>
  );
}
