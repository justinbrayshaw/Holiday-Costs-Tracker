import React, { useRef } from 'react';
import {
  cleanUkDateInput,
  isValidIso,
  isoToUk,
  ukToIso,
} from '../utils/formatters.js';

/**
 * UK `DD/MM/YYYY` date input pairing free-text numeric entry with a native
 * calendar picker button (`showPicker()`).
 */
export default function UkDateInput({
  id,
  label,
  value,
  onChange,
  required = false,
  helperText = null,
  placeholder = 'DD/MM/YYYY',
}) {
  const hiddenPickerRef = useRef(null);

  let isoForPicker = '';
  try {
    if (value && value.length === 10) {
      isoForPicker = ukToIso(value);
    }
  } catch {
    isoForPicker = '';
  }

  const handleTextChange = (e) => {
    const next = e.target.value;
    // Only auto-apply the slash mask when characters are added or typed;
    // when deleting, keep raw text so backspacing across slashes or digits works naturally.
    if (next.length < value.length) {
      onChange(next.replace(/[^\d/]/g, '').slice(0, 10));
      return;
    }
    onChange(cleanUkDateInput(next));
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData?.getData('text');
    if (pasted) {
      e.preventDefault();
      onChange(cleanUkDateInput(pasted));
    }
  };

  const handlePickerChange = (e) => {
    if (isValidIso(e.target.value)) {
      onChange(isoToUk(e.target.value));
    }
  };

  const openNativePicker = () => {
    const el = hiddenPickerRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      el.showPicker();
    } else {
      el.focus();
      el.click();
    }
  };

  return (
    <div>
      {label && (
        <label
          htmlFor={id}
          className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
        >
          {label}
          {required && <span className="ml-0.5 text-rose-500">*</span>}
        </label>
      )}
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          maxLength={10}
          value={value}
          onChange={handleTextChange}
          onPaste={handlePaste}
          placeholder={placeholder}
          required={required}
          className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-10 pl-3 text-sm text-slate-900 shadow-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
        />
        <input
          ref={hiddenPickerRef}
          type="date"
          tabIndex={-1}
          value={isoForPicker}
          onChange={handlePickerChange}
          className="pointer-events-none absolute right-2 h-6 w-6 opacity-0"
          aria-hidden="true"
        />
        <button
          type="button"
          onClick={openNativePicker}
          title="Choose from calendar"
          aria-label="Choose date from calendar"
          className="absolute right-2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
        >
          <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M5.75 2a.75.75 0 01.75.75V4h7V2.75a.75.75 0 011.5 0V4h.25A2.75 2.75 0 0118 6.75v8.5A2.75 2.75 0 0115.25 18H4.75A2.75 2.75 0 012 15.25v-8.5A2.75 2.75 0 014.75 4H5V2.75A.75.75 0 015.75 2zm-1 5.5c-.69 0-1.25.56-1.25 1.25v6.5c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25v-6.5c0-.69-.56-1.25-1.25-1.25H4.75z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      </div>
      {helperText && (
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{helperText}</p>
      )}
    </div>
  );
}
