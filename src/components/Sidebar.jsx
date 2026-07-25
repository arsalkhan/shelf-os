import { NavLink } from 'react-router-dom';
import { useState } from 'react';
import {
  IconChecklist,
  IconDots,
  IconHome2,
  IconLogout,
  IconMessageCircle2,
  IconNotebook,
  IconSettings,
  IconUserCircle,
  IconX,
} from '@tabler/icons-react';
import SettingsModal from './SettingsModal';
import { useApp } from '../context/AppContext';

const PRIMARY_NAV = [
  { to: '/', label: 'Home', icon: IconHome2, color: 'var(--shelf-h)' },
  { to: '/journal', label: 'Journal', icon: IconNotebook, color: 'var(--shelf-e)' },
  { to: '/coach', label: 'Coach', icon: IconMessageCircle2, color: 'var(--shelf-s)' },
];

export default function Sidebar() {
  const { logout } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  function openSettings() {
    setMenuOpen(false);
    setSettingsOpen(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        className="app-menu-trigger focus-ring"
        aria-label={menuOpen ? 'Close app menu' : 'Open app menu'}
        aria-expanded={menuOpen}
      >
        {menuOpen ? <IconX size={25} stroke={2} /> : <IconDots size={27} stroke={2.2} />}
      </button>

      {menuOpen && (
        <>
          <button
            type="button"
            className="app-menu-scrim"
            aria-label="Close app menu"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="app-menu-card">
            <div className="app-menu-brand">
              SHELF<span>OS</span>
            </div>
            <NavLink to="/tasks" onClick={() => setMenuOpen(false)} className="app-menu-item focus-ring">
              <IconChecklist size={23} stroke={1.8} />
              <span>Tasks</span>
            </NavLink>
            <NavLink to="/persona" onClick={() => setMenuOpen(false)} className="app-menu-item focus-ring">
              <IconUserCircle size={23} stroke={1.8} />
              <span>Persona</span>
            </NavLink>
            <button type="button" onClick={openSettings} className="app-menu-item focus-ring">
              <IconSettings size={23} stroke={1.8} />
              <span>Settings</span>
            </button>
            <button type="button" onClick={logout} className="app-menu-item app-menu-signout focus-ring">
              <IconLogout size={23} stroke={1.8} />
              <span>Sign out</span>
            </button>
          </aside>
        </>
      )}

      <nav className="app-tab-bar" aria-label="Primary navigation">
        <div className="app-tab-bar-inner">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `app-tab focus-ring ${isActive ? 'is-active' : ''}`}
                style={({ isActive }) => ({
                  '--tab-color': isActive ? item.color : 'var(--paper-dim)',
                })}
              >
                <span className="app-tab-icon">
                  <Icon size={31} stroke={1.85} aria-hidden />
                </span>
                <span className="app-tab-label">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
    </>
  );
}
