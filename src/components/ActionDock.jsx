export default function ActionDock({ children, className = '' }) {
  if (!children) return null;
  return (
    <div className={`mobile-action-dock ${className}`.trim()} role="toolbar" aria-label="Primary actions">
      <div className="mobile-action-dock-inner">
        {children}
      </div>
    </div>
  );
}
