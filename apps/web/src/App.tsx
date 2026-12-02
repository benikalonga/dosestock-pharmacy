import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, type NavItem } from './components/Layout';
import { DispensePage } from './pages/DispensePage';
import { Expiry } from './pages/Expiry';
import { Receive } from './pages/Receive';
import { Recalls } from './pages/Recalls';
import { Settings } from './pages/Settings';
import { StockPage } from './pages/StockPage';
import { SyncIssues } from './pages/SyncIssues';

const NAV: NavItem[] = [
  { to: '/', label: 'Dispense' },
  { to: '/stock', label: 'Stock' },
  { to: '/receive', label: 'Receive' },
  { to: '/expiry', label: 'Expiry' },
  { to: '/recalls', label: 'Recalls' },
  { to: '/sync', label: 'Sync' },
  { to: '/settings', label: 'Settings' },
];

export function App() {
  return (
    <Layout title="DoseStock" nav={NAV}>
      <Routes>
        <Route path="/" element={<DispensePage />} />
        <Route path="/stock" element={<StockPage />} />
        <Route path="/receive" element={<Receive />} />
        <Route path="/expiry" element={<Expiry />} />
        <Route path="/recalls" element={<Recalls />} />
        <Route path="/sync" element={<SyncIssues />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
