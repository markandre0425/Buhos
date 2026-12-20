import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ContractorApp } from '@/views/contractor/ContractorApp';
import { ForemanView } from '@/views/foreman/ForemanView';
import { HomeownerView } from '@/views/homeowner/HomeownerView';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<ContractorApp />} />
        <Route path="/f/:token" element={<ForemanView />} />
        <Route path="/o/:token" element={<HomeownerView />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster position="bottom-right" richColors />
    </BrowserRouter>
  );
}

export default App;
