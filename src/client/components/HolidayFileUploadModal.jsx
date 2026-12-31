import React, { useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal.jsx';
import ProgressBar from './ProgressBar.jsx';
import { api } from '../utils/api.js';
import { FileTextIcon, ImageIcon, UploadIcon, VideoIcon } from './Icons.jsx';

const MAX_VIDEO_BYTES = 90 * 1024 * 1024;
const MAX_DOC_IMAGE_BYTES = 20 * 1024 * 1024;

const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.mov', '.webm']);
const DOC_EXTS = new Set(['.pdf']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const ACCEPT_ALL =
  '.mp4,.m4v,.mov,.webm,.pdf,.jpg,.jpeg,.png,.webp,video/mp4,video/webm,video/quicktime,application/pdf,image/jpeg,image/png,image/webp';
const ACCEPT_DOCS_IMAGES = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';

function getFileExtension(name) {
  const idx = String(name || '').lastIndexOf('.');
  return idx >= 0 ? String(name).slice(idx).toLowerCase() : '';
}

function classifyFileByExt(name) {
  const ext = getFileExtension(name);
  if (VIDEO_EXTS.has(ext)) return { kind: 'video', maxBytes: MAX_VIDEO_BYTES };
  if (DOC_EXTS.has(ext)) return { kind: 'pdf', maxBytes: MAX_DOC_IMAGE_BYTES };
  if (IMAGE_EXTS.has(ext)) return { kind: 'image', maxBytes: MAX_DOC_IMAGE_BYTES };
  return null;
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Modal for uploading a holiday video (single slot, <= 90 MB), PDF (<= 20 MB),
 * or image (<= 20 MB), with drag-and-drop, overwrite preview, and live progress bar.
 */
export default function HolidayFileUploadModal({
  isOpen,
  onClose,
  holiday,
  existingFiles = [],
  allowVideoUploads = true,
  uploadQuotaBytes = null,
  onUploaded,
}) {
  const inputRef = useRef(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedFile(null);
    setDragging(false);
    setUploading(false);
    setProgress(0);
    setError('');
  }, [isOpen, holiday?.id]);

  const selectedMeta = useMemo(
    () => (selectedFile ? classifyFileByExt(selectedFile.name) : null),
    [selectedFile]
  );

  const overwriteNotice = useMemo(() => {
    if (!selectedFile || !selectedMeta) return null;
    if (selectedMeta.kind === 'video') {
      const existingVideo = existingFiles.find((f) => f.kind === 'video');
      if (existingVideo) {
        return `Uploading this video will replace the current overview video (${existingVideo.original_name}).`;
      }
      return null;
    }
    const lowerName = selectedFile.name.trim().toLowerCase();
    const existingMatch = existingFiles.find(
      (f) => f.original_name.trim().toLowerCase() === lowerName
    );
    if (existingMatch) {
      return `A file named "${existingMatch.original_name}" already exists on this holiday — uploading will overwrite it.`;
    }
    return null;
  }, [selectedFile, selectedMeta, existingFiles]);

  if (!holiday) return null;

  const validateAndSelect = (file) => {
    setError('');
    if (!file) return;
    const meta = classifyFileByExt(file.name);
    if (!meta || (!allowVideoUploads && meta.kind === 'video')) {
      setSelectedFile(null);
      setError(
        allowVideoUploads
          ? 'Unsupported file type. Allowed: MP4, WebM, MOV videos; PDF documents; JPG, PNG, WebP images.'
          : 'Unsupported file type. Allowed: PDF documents and JPG, PNG, or WebP images.'
      );
      return;
    }
    if (file.size === 0) {
      setSelectedFile(null);
      setError('Selected file is empty.');
      return;
    }
    if (file.size > meta.maxBytes) {
      const limitMb = Math.round(meta.maxBytes / (1024 * 1024));
      setSelectedFile(null);
      setError(
        `"${file.name}" is ${formatFileSize(file.size)}, which exceeds the ${limitMb} MB limit for ${
          meta.kind === 'video' ? 'videos' : 'PDFs and images'
        }.`
      );
      return;
    }
    setSelectedFile(file);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (inputRef.current) inputRef.current.value = '';
    validateAndSelect(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (uploading) return;
    const file = e.dataTransfer?.files?.[0];
    validateAndSelect(file);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile || uploading) return;
    setError('');
    setUploading(true);
    setProgress(0);
    try {
      const res = await api.uploadHolidayFile(holiday.id, selectedFile, {
        onProgress: (pct) => setProgress(pct),
      });
      setProgress(100);
      onUploaded?.(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!uploading) onClose();
      }}
      title="Upload File to Holiday"
      maxWidth="max-w-md"
    >
      <form onSubmit={handleUpload} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
          Attaching file to <strong>{holiday.name}</strong>. Stored locally on your server (never
          committed to Git).
        </div>

        <input
          ref={inputRef}
          type="file"
          accept={allowVideoUploads ? ACCEPT_ALL : ACCEPT_DOCS_IMAGES}
          onChange={handleFileChange}
          disabled={uploading}
          className="hidden"
          aria-label="Choose file to upload"
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!uploading) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
            dragging
              ? 'border-teal-500 bg-teal-50/70 dark:border-teal-400 dark:bg-teal-950/40'
              : 'border-slate-300 bg-slate-50/50 hover:border-teal-400 dark:border-slate-700 dark:bg-slate-800/30 dark:hover:border-teal-600'
          }`}
        >
          <UploadIcon className="h-7 w-7 text-teal-600 dark:text-teal-400" />
          <p className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-200">
            {allowVideoUploads
              ? 'Drop a video, PDF, or image here'
              : 'Drop a PDF or image here'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {allowVideoUploads
              ? 'Videos (MP4, WebM, MOV · max 90 MB) · PDFs & Images (JPG, PNG, WebP · max 20 MB)'
              : 'PDFs & Images (JPG, PNG, WebP · max 20 MB each)'}
            {uploadQuotaBytes ? ` · Household limit ${Math.round(uploadQuotaBytes / (1024 * 1024))} MB` : ''}
          </p>
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="mt-3 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Choose File...
          </button>
        </div>

        {selectedFile && selectedMeta && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800/70">
            <div className="flex min-w-0 items-center gap-2">
              {selectedMeta.kind === 'video' ? (
                <VideoIcon className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              ) : selectedMeta.kind === 'pdf' ? (
                <FileTextIcon className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              ) : (
                <ImageIcon className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
              )}
              <div className="min-w-0">
                <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                  {selectedFile.name}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  {formatFileSize(selectedFile.size)} ·{' '}
                  {selectedMeta.kind === 'video'
                    ? 'Overview Video'
                    : selectedMeta.kind === 'pdf'
                      ? 'PDF Document'
                      : 'Image'}
                </div>
              </div>
            </div>
            {!uploading && (
              <button
                type="button"
                onClick={() => setSelectedFile(null)}
                className="shrink-0 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Change
              </button>
            )}
          </div>
        )}

        {overwriteNotice && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
            {overwriteNotice}
          </div>
        )}

        {uploading && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-700 tabular-nums dark:text-slate-300">
              <span>{progress < 100 ? 'Uploading...' : 'Verifying & saving...'}</span>
              <span>{progress}%</span>
            </div>
            <ProgressBar
              percent={progress}
              heightClass="h-2"
              tone="teal"
              label={`Upload progress ${progress}%`}
            />
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!selectedFile || uploading}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {uploading ? 'Uploading...' : overwriteNotice ? 'Upload & Replace' : 'Upload File'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
