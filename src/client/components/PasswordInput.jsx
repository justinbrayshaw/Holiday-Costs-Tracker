import React, { useState } from 'react';
import { EyeIcon, EyeOffIcon } from './Icons.jsx';

/**
 * Passphrase input with an accessible Show / Hide eye-toggle button.
 */
export default function PasswordInput({
  id,
  value,
  onChange,
  className = '',
  showLabel = 'Show passphrase',
  hideLabel = 'Hide passphrase',
  ...rest
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        className={`w-full rounded-lg border border-slate-300 bg-white py-2 pr-10 pl-3 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 ${className}`}
        {...rest}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-400 hover:text-slate-700 focus:text-teal-700 focus:outline-none dark:text-slate-500 dark:hover:text-slate-200 dark:focus:text-teal-400"
      >
        {visible ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
      </button>
    </div>
  );
}
