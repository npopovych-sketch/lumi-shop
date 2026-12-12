import React, { useEffect, useState } from 'react';
import {
  BrowserRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Footer, Header } from '../design-system';
import { ShopProvider, useShop } from './context/ShopContext';
import { SearchModal } from './components/SearchModal';
import { FavoritesModal } from './components/FavoritesModal';
import { HomePage } from './pages/HomePage';
import { ProductPage } from './pages/ProductPage';
import { ScentsPage } from './pages/ScentsPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrderSuccessPage } from './pages/OrderSuccessPage';
import { CandleCarePage, PaymentDeliveryPage } from './pages/InfoPages';
import { OrderRecord } from './types/shop';

function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { cartCount, favorites, toast, dismissToast } = useShop();

  const [searchOpen, setSearchOpen] = useState(false);
  const [favoritesOpen, setFavoritesOpen] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  const handleNavigate = (path: string, state?: { order?: OrderRecord }) => {
    navigate(path, state ? { state } : undefined);
  };

  const handleSectionClick = (sectionId: string) => {
    const scrollToEl = () => {
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };

    if (location.pathname !== '/') {
      navigate('/');
      window.setTimeout(scrollToEl, 120);
    } else {
      scrollToEl();
    }
  };

  return (
    <div className="lumi-app">
      <Header
        cartCount={cartCount}
        favoritesCount={favorites.length}
        activePath={location.pathname}
        onNavigate={handleNavigate}
        onSectionClick={handleSectionClick}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenFavorites={() => setFavoritesOpen(true)}
      />

      <main className="lumi-main">
        <Routes>
          <Route path="/" element={<HomePage onNavigate={handleNavigate} />} />
          <Route path="/product" element={<ProductPage onNavigate={handleNavigate} />} />
          <Route path="/scents" element={<ScentsPage onNavigate={handleNavigate} />} />
          <Route path="/cart" element={<CartPage onNavigate={handleNavigate} />} />
          <Route path="/checkout" element={<CheckoutPage onNavigate={handleNavigate} />} />
          <Route
            path="/order-success/:orderNumber"
            element={<OrderSuccessPage onNavigate={handleNavigate} />}
          />
          <Route
            path="/payment-delivery"
            element={<PaymentDeliveryPage onNavigate={handleNavigate} />}
          />
          <Route
            path="/candle-care"
            element={<CandleCarePage onNavigate={handleNavigate} />}
          />
          <Route path="*" element={<HomePage onNavigate={handleNavigate} />} />
        </Routes>
      </main>

      <Footer onNavigate={handleNavigate} onSectionClick={handleSectionClick} />

      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={handleNavigate}
      />

      <FavoritesModal
        open={favoritesOpen}
        onClose={() => setFavoritesOpen(false)}
        onNavigate={handleNavigate}
      />

      {toast && (
        <div className="lumi-toast" role="status" aria-live="polite">
          <span>{toast.message}</span>
          <button
            type="button"
            className="lumi-toast__link"
            onClick={() => {
              dismissToast();
              handleNavigate('/cart');
            }}
          >
            Кошик
          </button>
          <button
            type="button"
            className="lumi-toast__close"
            onClick={dismissToast}
            aria-label="Закрити сповіщення"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ShopProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </ShopProvider>
  );
}
