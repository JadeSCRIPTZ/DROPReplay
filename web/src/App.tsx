import { useEffect } from 'react';
import { generateDemo } from './core/demo';
import { loadBundle } from './core/replay';
import { useApp } from './state/store';
import { Dashboard } from './ui/Dashboard';
import { TopNav } from './ui/TopNav';
import { ViewerPage } from './ui/ViewerPage';

export function openDemo(): void {
  useApp.getState().openReplay(loadBundle(generateDemo()));
}

export function App() {
  const view = useApp((s) => s.view);

  // `?demo` opens Demo Mode directly (handy for links and automated checks).
  useEffect(() => {
    if (new URLSearchParams(location.search).has('demo')) openDemo();
  }, []);

  return (
    <div className="flex h-full flex-col">
      <TopNav />
      <main className="min-h-0 flex-1">{view === 'viewer' ? <ViewerPage /> : <Dashboard />}</main>
    </div>
  );
}
