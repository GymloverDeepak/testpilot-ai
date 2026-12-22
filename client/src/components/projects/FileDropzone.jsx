import { useEffect, useRef, useState } from 'react';
import { AlertCircle, FileText, UploadCloud, X } from 'lucide-react';

import {
  ALLOWED_DOC_EXTENSIONS,
  DOC_ACCEPT,
  MAX_DOC_FILES,
  getFileExtension,
} from '../../utils/validation.js';
import { formatFileSize } from '../../utils/format.js';

const EXTENSION_STYLES = {
  pdf: 'bg-rose-500/10 text-rose-300 ring-rose-400/25',
  docx: 'bg-sky-500/10 text-sky-300 ring-sky-400/25',
  md: 'bg-primary-500/10 text-primary-300 ring-primary-400/25',
  txt: 'bg-slate-500/10 text-slate-300 ring-slate-400/25',
};

const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');

/**
 * Drag-and-drop file picker. It only selects files; the parent validates them
 * (see validateDocFiles) and decides when to upload.
 * `existingCount`: documents already stored, counted toward the 5-file limit.
 * `disabled`: blocks selection, e.g. while an upload is running.
 */
export default function FileDropzone({
  files,
  rejected,
  onAddFiles,
  onRemoveFile,
  onDismissRejected,
  existingCount = 0,
  disabled = false,
}) {
  const inputRef = useRef(null);
  const zoneRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const isFull = disabled || existingCount + files.length >= MAX_DOC_FILES;

  // A file dropped next to the zone would make the browser open it and leave the
  // page (losing the form). While this picker is shown, such drops are ignored.
  useEffect(() => {
    const outside = (event) => {
      if (hasFiles(event) && !zoneRef.current?.contains(event.target)) {
        event.preventDefault();
        if (event.type === 'dragover') event.dataTransfer.dropEffect = 'none';
      }
    };
    window.addEventListener('dragover', outside);
    window.addEventListener('drop', outside);
    return () => {
      window.removeEventListener('dragover', outside);
      window.removeEventListener('drop', outside);
    };
  }, []);

  const handleDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    // When the list is full, the files still go to validation so the user sees why they were not added.
    if (!disabled && event.dataTransfer.files.length) onAddFiles(Array.from(event.dataTransfer.files));
  };

  const handleDragLeave = (event) => {
    // Moving over the zone's own children fires dragleave too; only reset when really leaving.
    if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
  };

  const handleChange = (event) => {
    if (event.target.files.length) onAddFiles(Array.from(event.target.files));
    event.target.value = ''; // allow choosing the same file again after removing it
  };

  return (
    <div className="space-y-3">
      <div
        ref={zoneRef}
        data-testid="documentation-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
          if (!disabled) setDragging(true);
        }}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-colors ${
          dragging
            ? 'border-primary-400 bg-primary-500/10'
            : 'border-navy-600 bg-navy-900/50 hover:border-navy-600 hover:bg-navy-900/80'
        }`}
      >
        <span
          className={`flex h-12 w-12 items-center justify-center rounded-2xl ring-1 transition-colors ${
            dragging ? 'bg-primary-500/20 text-primary-300 ring-primary-400/40' : 'bg-navy-800 text-slate-400 ring-navy-600'
          }`}
        >
          <UploadCloud size={24} aria-hidden="true" />
        </span>
        <p className="mt-3 text-sm text-slate-200">
          <span className="font-medium">Drag and drop files here</span>
          <span className="text-slate-400"> or </span>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={isFull}
            className="font-medium text-primary-300 underline-offset-4 hover:underline disabled:text-slate-500 disabled:no-underline"
          >
            browse
          </button>
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {ALLOWED_DOC_EXTENSIONS.map((e) => e.toUpperCase()).join(', ')} · up to 10 MB each · max {MAX_DOC_FILES} files per project
        </p>
        <input
          ref={inputRef}
          id="documentation"
          type="file"
          multiple
          accept={DOC_ACCEPT}
          onChange={handleChange}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
        />
      </div>

      {rejected.length > 0 && (
        <div role="alert" className="rounded-xl border border-rose-400/25 bg-rose-500/5 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <p className="flex items-center gap-2 text-sm font-medium text-rose-300">
              <AlertCircle size={16} aria-hidden="true" />
              {rejected.length === 1 ? '1 file was not added' : `${rejected.length} files were not added`}
            </p>
            <button
              type="button"
              onClick={onDismissRejected}
              aria-label="Dismiss"
              className="rounded-md p-0.5 text-rose-300/70 hover:text-rose-200"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {rejected.map((r, i) => (
              <li key={`${r.name}-${i}`} className="text-slate-300">
                <span className="font-medium break-all">{r.name}</span>
                <span className="text-rose-300/90">: {r.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {files.length > 0 && (
        <ul className="space-y-2" aria-label="Selected documentation files">
          {files.map((file) => {
            const ext = getFileExtension(file.name);
            return (
              <li
                key={file.name}
                className="flex items-center gap-3 rounded-xl border border-navy-700 bg-navy-900/60 px-3 py-2.5 animate-fade-in"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ${EXTENSION_STYLES[ext]}`}>
                  <FileText size={17} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-100" title={file.name}>
                    {file.name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {ext.toUpperCase()} · {formatFileSize(file.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveFile(file.name)}
                  disabled={disabled}
                  aria-label={`Remove ${file.name}`}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
