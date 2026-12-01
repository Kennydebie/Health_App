import type { ReactNode } from 'react';
import { CalendarDays, ChartNoAxesCombined, House, Settings2, ShoppingBasket } from 'lucide-react';

export type Page = 'dashboard' | 'planner' | 'plan' | 'shopping' | 'progress' | 'settings';

interface AppShellProps {
  page: Page;
  setPage: (page: Page) => void;
  children: ReactNode;
  name: string;
}

const destinations = [
  { id: 'dashboard', label: 'Vandaag', Icon: House },
  { id: 'planner', label: 'Voedingsplan', Icon: CalendarDays },
  { id: 'shopping', label: 'Boodschappen', Icon: ShoppingBasket },
  { id: 'progress', label: 'Voortgang', Icon: ChartNoAxesCombined },
  { id: 'settings', label: 'Instellingen', Icon: Settings2 },
] as const;

export function AppShell({ page, setPage, children, name }: AppShellProps) {
  const active = page === 'plan' ? 'planner' : page;
  const initial = Array.from(name.trim())[0]?.toLocaleUpperCase('nl-NL');
  const links = (mobile: boolean) => destinations.map(({ id, label, Icon }) => (
    <button key={id} type="button" data-page={id} aria-label={mobile && id === 'planner' ? 'Menu, voedingsplan' : undefined} aria-current={active === id ? 'page' : undefined} onClick={() => setPage(id)}>
      {mobile ? <Icon size={20} aria-hidden="true" /> : null}<span>{mobile && id === 'planner' ? 'Menu' : label}</span>
    </button>
  ));

  return (
    <div className="p75-shell">
      <a className="p75-skip" href="#hoofdinhoud">Naar inhoud</a>
      <header className="p75-masthead">
        <div className="p75-masthead__inner">
          <button className="p75-wordmark" type="button" onClick={() => setPage('dashboard')}>
            <span className="p75-wordmark__seal" aria-hidden="true">75</span><strong>Project 75</strong>
          </button>
          <nav className="p75-desktop-nav" aria-label="Hoofdnavigatie">{links(false)}</nav>
          {initial ? <span className="p75-account" aria-hidden="true">{initial}</span> : null}
        </div>
      </header>
      <main id="hoofdinhoud" className="p75-main" tabIndex={-1}>{children}</main>
      <nav className="p75-tabbar" aria-label="Hoofdnavigatie">{links(true)}</nav>
    </div>
  );
}
