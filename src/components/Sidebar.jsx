import { NavLink } from 'react-router-dom';
import { useState } from 'react';
import SettingsModal from './SettingsModal';

const NAV = [
  { to: '/', label: 'Home', hint: 'Today' },
  { to: '/journal', label: 'Journal', hint: 'Write' },
  { to: '/coach', label: 'Coach', hint: 'Talk' },
  { to: '/persona', label: 'Persona', hint: 'Know' },
  { to: '/tasks', label: 'Tasks', hint: 'Do' },
];

export default function Sidebar() {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <>
      <aside
        className="hidden md:flex flex-col w-56 shrink-0 border-r px-4 py-6"
        style={{ borderColor: 'var(--ink-line)' }}
      >
        <div className="font-display text-xl mb-8 px-2 tracking-tight">
          SHELF<span style={{ color: 'var(--shelf-h)' }}>OS</span>
        </div>
        <nav className="flex flex-col gap-1">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `focus-ring flex items-baseline justify-between px-3 py-2 rounded-md text-sm transition-colors ${
                  isActive ? '' : 'opacity-60 hover:opacity-100'
                }`
              }
              style={({ isActive }) => ({
                background: isActive ? 'var(--ink-raised)' : 'transparent',
              })}
            >
              <span className="font-display">{item.label}</span>
              <span className="font-mono text-xs" style={{ color: 'var(--paper-dim)' }}>{item.hint}</span>
            </NavLink>
          ))}
        </nav>
        <button
          onClick={() => setSettingsOpen(true)}
          className="focus-ring mt-auto text-sm px-3 py-2 rounded-md text-left opacity-60 hover:opacity-100"
        >
          Settings
        </button>
      </aside>

      {/* Mobile bottom nav */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-20 flex border-t"
        style={{ borderColor: 'var(--ink-line)', background: 'var(--ink-raised)' }}
      >
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              `focus-ring flex-1 text-center py-3 text-xs font-display ${isActive ? '' : 'opacity-50'}`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
    </>
  );
}
