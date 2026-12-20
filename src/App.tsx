import { useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Toaster } from 'sonner';
import { ContractorApp } from '@/views/contractor/ContractorApp';
import { VerifyEmailView } from '@/views/contractor/VerifyEmailView';
import { ResetPasswordView } from '@/views/contractor/ResetPasswordView';
import { ForemanView } from '@/views/foreman/ForemanView';
import { HomeownerView } from '@/views/homeowner/HomeownerView';
import { DemoBanner } from '@/demo/DemoBanner';
import { getDemoRoleFromUrl, setDemoRole } from '@/demo/demoApi';

function DemoRouteSync() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const urlRole = getDemoRoleFromUrl();
    if (!urlRole) return;
    setDemoRole(urlRole);
    if (urlRole === 'foreman' && !location.pathname.startsWith('/f/')) {
      navigate('/f/demo-foreman?demo=foreman', { replace: true });
    } else if (urlRole === 'homeowner' && !location.pathname.startsWith('/o/')) {
      navigate('/o/demo-owner?demo=homeowner', { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  return null;
}

export function App() {
  return (
    <BrowserRouter>
      <DemoRouteSync />
      <DemoBanner />
      <Routes>
        <Route path="/" element={<ContractorApp />} />
        <Route path="/verify-email" element={<VerifyEmailView />} />
        <Route path="/reset-password" element={<ResetPasswordView />} />
        <Route path="/f/:token" element={<ForemanView />} />
        <Route path="/o/:token" element={<HomeownerView />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster position="bottom-right" richColors />
    </BrowserRouter>
  );
}

export default App;
