import React, { useEffect, useId, useRef, useState } from 'react';
import { MoreHorizontalIcon } from './Icons.jsx';

/**
 * Accessible overflow action menu (`⋯`) with outside-click and Escape dismissal,
 * keyboard arrow navigation, and automatic upward flip near the viewport bottom.
 */
export default function DropdownMenu({
  items = [],
  label = 'More actions',
  align = 'right',
  buttonClassName = '',
  children = null,
}) {
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();

  const visibleItems = items.filter((item) => item && !item.hidden);

  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }

      if (!menuRef.current) return;
      const focusableItems = Array.from(
        menuRef.current.querySelectorAll('[role="menuitem"]:not([disabled])')
      );
      if (focusableItems.length === 0) return;

      const idx = focusableItems.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        focusableItems[(idx + 1 + focusableItems.length) % focusableItems.length].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        focusableItems[(idx - 1 + focusableItems.length) % focusableItems.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        focusableItems[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        focusableItems[focusableItems.length - 1].focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  const toggleMenu = (e) => {
    e.stopPropagation();
    setOpen((prev) => {
      const next = !prev;
      if (next && buttonRef.current) {
        const rect = buttonRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const estimatedHeight = visibleItems.length * 36 + 16;
        setOpenUpward(spaceBelow < estimatedHeight && rect.top > estimatedHeight);
      }
      return next;
    });
  };

  return (
    <div ref={containerRef} className="relative inline-block text-left">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={toggleMenu}
        className={
          buttonClassName ||
          'inline-flex items-center justify-center rounded-md border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus:ring-2 focus:ring-teal-600/30 focus:outline-none dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
        }
      >
        {children || <MoreHorizontalIcon className="h-4 w-4" />}
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          className={`absolute z-40 min-w-[190px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900 ${
            align === 'left' ? 'left-0' : 'right-0'
          } ${openUpward ? 'bottom-full mb-1' : 'top-full mt-1'}`}
        >
          {visibleItems.map((item, idx) => {
            const itemClass = `flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50 ${
              item.danger
                ? 'text-rose-700 hover:bg-rose-50 focus:bg-rose-50 focus:outline-none dark:text-rose-400 dark:hover:bg-rose-950/50 dark:focus:bg-rose-950/50'
                : 'text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none dark:text-slate-200 dark:hover:bg-slate-800 dark:focus:bg-slate-800'
            }`;
            return (
              <React.Fragment key={item.key || item.label || idx}>
                {item.dividerBefore && (
                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                )}
                {item.href ? (
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    role="menuitem"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(false);
                    }}
                    className={itemClass}
                  >
                    {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                    <span className="flex-1">{item.label}</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(false);
                      item.onClick?.();
                    }}
                    className={itemClass}
                  >
                    {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                    <span className="flex-1">{item.label}</span>
                  </button>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
