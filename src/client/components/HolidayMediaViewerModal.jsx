import React, { useState } from 'react';
import Modal from './Modal.jsx';
import { downloadApiFile } from '../utils/api.js';
import { formatFileSize } from './HolidayFileUploadModal.jsx';
import { DownloadIcon, TrashIcon, UploadIcon } from './Icons.jsx';

/**
 * In-app modal player/viewer for a holiday's overview video (streaming with Range seeking)
 * or attached image, with quick Download, Replace Video, and Delete actions.
 */
export default function HolidayMediaViewerModal({
  isOpen,
  onClose,
  holidayName = '',
  file,
  onRequestReplace,
  onRequestDelete,
}) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  if (!file) return null;

  const isVideo = file.kind === 'video';

  const handleDownload = async () => {
    setError('');
    setDownloading(true);
    try {
      await downloadApiFile(file.downloadUrl, file.original_name);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isVideo ? `${holidayName} — Overview Video` : file.original_name}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950 dark:border-slate-800">
          {isVideo ? (
            <video
              key={file.id}
              src={file.url}
              controls
              playsInline
              preload="metadata"
              className="mx-auto max-h-[68vh] w-full bg-black"
            />
          ) : (
            <div className="flex max-h-[68vh] items-center justify-center bg-slate-100 p-2 dark:bg-slate-950">
              <img
                key={file.id}
                src={file.url}
                alt={file.original_name}
                className="max-h-[65vh] w-auto max-w-full rounded-lg object-contain"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="min-w-0 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {file.original_name}
            </span>
            <span className="ml-2 tabular-nums">({formatFileSize(file.size_bytes)})</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isVideo && onRequestReplace && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestReplace();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <UploadIcon className="h-3.5 w-3.5" />
                <span>Replace Video</span>
              </button>
            )}
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <DownloadIcon className="h-3.5 w-3.5" />
              <span>{downloading ? 'Downloading...' : 'Download'}</span>
            </button>
            {onRequestDelete && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestDelete(file);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
              >
                <TrashIcon className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
