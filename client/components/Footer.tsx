import { Link } from "react-router-dom";
import { useWallet } from "@/contexts/WalletContext";

export default function Footer() {
  const { isConnected, isAdmin } = useWallet();

  return (
    <footer className="bg-[hsl(var(--background))] border-t border-[hsl(var(--border))] pt-24 pb-12">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-16 mb-20">
          {/* Brand Info */}
          <div>
            <Link to="/" className="inline-flex items-center gap-3 mb-8 group">
              <img
                src="/logo.jpg"
                alt="Locomotive Logo"
                className="h-9 w-auto object-contain rounded-md"
              />
              <span className="font-serif text-3xl tracking-tight text-[hsl(var(--foreground))] group-hover:text-[hsl(var(--primary))] transition-colors">
                LOCOMOTIVE
              </span>
            </Link>
            <p className="text-[hsl(var(--muted-foreground))] font-light leading-relaxed mb-8 max-w-xs">
              The manifestation of individual identity through premium silhouettes and artisanal engineering.
            </p>
          </div>

          {/* Platform Links */}
          <div className="footer-second-font">
            <h4 className="text-xl mb-8">Platform</h4>
            <ul className="space-y-4">
              <li>
                <Link to="/merch-designs" className="text-sm text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--primary))] transition-colors uppercase tracking-widest">
                  The Archive
                </Link>
              </li>
              <li>
                <Link to="/identity-engineering" className="text-sm text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--primary))] transition-colors uppercase tracking-widest">
                  The Kitchen
                </Link>
              </li>
              {isConnected && (
                <li>
                  <Link to="/dashboard" className="text-sm text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--primary))] transition-colors uppercase tracking-widest">
                    Dashboard
                  </Link>
                </li>
              )}
            </ul>
          </div>

          {/* Resources Links */}
          <div className="footer-second-font">
            <h4 className="text-xl mb-8">Resources</h4>
            <ul className="space-y-4">
              <li>
                <a href="/#faq" className="text-sm text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--primary))] transition-colors uppercase tracking-widest">
                  FAQ
                </a>
              </li>
              <li>
                <span className="text-sm text-[hsl(var(--muted-foreground))]/50 uppercase tracking-widest">
                  Brand Guidelines
                </span>
              </li>
              <li>
                {isConnected ? (
                  <Link
                    to={isAdmin ? "/admin/support" : "/support"}
                    className="text-sm text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--primary))] transition-colors uppercase tracking-widest"
                  >
                    Support
                  </Link>
                ) : (
                  <span className="text-sm text-[hsl(var(--muted-foreground))]/50 uppercase tracking-widest">
                    Support
                  </span>
                )}
              </li>
            </ul>
          </div>

          {/* Social Links */}
          <div className="footer-second-font">
            <h4 className="text-xl mb-8">Socials</h4>
            <ul className="space-y-4">
              <li>
                <a
                  href="https://www.instagram.com/thelocomotivestore?stkn=emtiZ29xc3g5bG1u&utm_source=qr"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--primary))] transition-colors uppercase tracking-widest"
                >
                  Instagram
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-12 border-t border-[hsl(var(--border))] flex flex-col md:flex-row justify-between items-center gap-6">
          <p className="text-[10px] text-[hsl(var(--muted-foreground))] uppercase tracking-[0.3em]">
            &copy; {new Date().getFullYear()} Stuph Chain LLC. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
