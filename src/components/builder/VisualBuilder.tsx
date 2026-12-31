'use client';

import React, { useState, useCallback, useEffect } from 'react';
import type { DeviceTarget } from '@prisma/client';
import Link from 'next/link';
import {
  ArrowLeft,
  Monitor,
  Tablet,
  Smartphone,
  Undo2,
  Redo2,
  Save,
  Eye,
  MousePointerClick,
  LayoutDashboard,
} from 'lucide-react';
import type { BuilderChange, DevicePreview, EditorMode } from './types';
import LiveEditor from './LiveEditor';
import CanvasEditor from './CanvasEditor';

// ============================================================
// VisualBuilder — top-level wrapper that switches between
// LiveEditor (iframe proxy) and CanvasEditor (drag-and-drop).
// ============================================================

interface VisualBuilderProps {
  testId: string;
  testName: string;
  targetUrl: string;
  /** The devices the test runs on. */
  testDevice: DeviceTarget;
  variant: { id: string; name: string; domChanges: BuilderChange[] };
  /** False once the test has started, or for a view-only role. */
  editable: boolean;
}

interface BuilderState {
  mode: EditorMode;
  device: DevicePreview;
  changes: BuilderChange[];
  undoStack: BuilderChange[][];
  redoStack: BuilderChange[][];
  isSaving: boolean;
  isDirty: boolean;
  error: string | null;
}

export default function VisualBuilder({ testId, testName, targetUrl, testDevice, variant, editable }: VisualBuilderProps) {
  const [state, setState] = useState<BuilderState>({
    mode: 'live',
    device: testDevice === 'ALL' ? 'desktop' : (testDevice.toLowerCase() as DevicePreview),
    changes: variant.domChanges,
    undoStack: [],
    redoStack: [],
    isSaving: false,
    isDirty: false,
    error: null,
  });

  // ---- Mutation helpers ----

  const addChange = useCallback((change: BuilderChange) => {
    setState((prev) => ({
      ...prev,
      changes: [...prev.changes, change],
      undoStack: [...prev.undoStack, prev.changes],
      redoStack: [],
      isDirty: true,
    }));
  }, []);

  const undo = useCallback(() => {
    setState((prev) => {
      if (prev.undoStack.length === 0) return prev;
      const undoStack = [...prev.undoStack];
      const previousChanges = undoStack.pop()!;
      return {
        ...prev,
        changes: previousChanges,
        undoStack,
        redoStack: [...prev.redoStack, prev.changes],
        isDirty: true,
      };
    });
  }, []);

  const redo = useCallback(() => {
    setState((prev) => {
      if (prev.redoStack.length === 0) return prev;
      const redoStack = [...prev.redoStack];
      const nextChanges = redoStack.pop()!;
      return {
        ...prev,
        changes: nextChanges,
        undoStack: [...prev.undoStack, prev.changes],
        redoStack,
        isDirty: true,
      };
    });
  }, []);

  // ---- Save ----

  async function handleSave() {
    const saved = state.changes;
    setState((prev) => ({ ...prev, isSaving: true, error: null }));
    let error: string | null = null;
    try {
      const res = await fetch('/api/variants', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ testId, variantId: variant.id, domChanges: saved }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        error = body?.error ?? 'The variant could not be saved.';
      }
    } catch {
      error = 'The variant could not be saved. Check your connection and try again.';
    }
    setState((prev) => ({
      ...prev,
      isSaving: false,
      error,
      // Edits made while saving still need saving
      isDirty: error !== null || prev.changes !== saved,
    }));
  }

  // Warn before closing the tab with unsaved work
  useEffect(() => {
    if (!state.isDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state.isDirty]);

  // ---- Device button helper ----

  const devices: { id: DevicePreview; icon: React.ReactNode; label: string }[] = [
    { id: 'mobile', icon: <Smartphone size={16} />, label: 'Mobile' },
    { id: 'tablet', icon: <Tablet size={16} />, label: 'Tablet' },
    { id: 'desktop', icon: <Monitor size={16} />, label: 'Desktop' },
  ];

  return (
    <div className="flex flex-col h-screen bg-gray-50">
      {/* ---- Toolbar ---- */}
      <header className="h-12 bg-white border-b border-gray-200 flex items-center px-4 gap-3 shrink-0 z-20">
        <Link href={`/tests/${testId}`} title="Back to test" className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100">
          <ArrowLeft size={16} />
        </Link>
        <div className="min-w-0 max-w-48 leading-tight">
          <p className="text-xs font-medium text-gray-900 truncate">{testName}</p>
          <p className="text-[11px] text-gray-500 truncate">{variant.name}</p>
        </div>

        {/* Mode toggle */}
        <div className="flex items-center bg-gray-100 rounded-lg p-0.5">
          <button
            onClick={() => setState((p) => ({ ...p, mode: 'live' }))}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              state.mode === 'live'
                ? 'bg-white shadow-sm text-gray-900'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <MousePointerClick size={14} />
            Live Edit
          </button>
          <button
            onClick={() => setState((p) => ({ ...p, mode: 'canvas' }))}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              state.mode === 'canvas'
                ? 'bg-white shadow-sm text-gray-900'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <LayoutDashboard size={14} />
            Canvas
          </button>
        </div>

        {/* Separator */}
        <div className="w-px h-6 bg-gray-200" />

        {/* Device preview buttons */}
        <div className="flex items-center gap-1">
          {devices.map((d) => (
            <button
              key={d.id}
              onClick={() => setState((p) => ({ ...p, device: d.id }))}
              title={d.label}
              className={`p-1.5 rounded-md transition-colors ${
                state.device === d.id
                  ? 'bg-blue-50 text-blue-600'
                  : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'
              }`}
            >
              {d.icon}
            </button>
          ))}
        </div>

        {/* Separator */}
        <div className="w-px h-6 bg-gray-200" />

        {/* Undo / Redo */}
        <div className="flex items-center gap-1">
          <button
            onClick={undo}
            disabled={state.undoStack.length === 0}
            title="Undo"
            className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Undo2 size={16} />
          </button>
          <button
            onClick={redo}
            disabled={state.redoStack.length === 0}
            title="Redo"
            className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Redo2 size={16} />
          </button>
        </div>

        {/* Changes badge */}
        {state.changes.length > 0 && (
          <span className="text-xs text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
            {state.changes.length} change{state.changes.length !== 1 && 's'}
          </span>
        )}

        {/* Spacer */}
        <div className="flex-1" />

        {/* Preview: posted as a form, because many changes don't fit in a URL */}
        <form action="/api/proxy" method="post" target="_blank">
          <input type="hidden" name="url" value={targetUrl} />
          <input type="hidden" name="changes" value={JSON.stringify(state.changes)} />
          <button
            type="submit"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
          >
            <Eye size={14} />
            Preview
          </button>
        </form>

        {/* Save */}
        <button
          onClick={handleSave}
          disabled={!editable || state.isSaving || !state.isDirty}
          className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Save size={14} />
          {state.isSaving ? 'Saving...' : 'Save Variant'}
        </button>
      </header>

      {!editable && (
        <p role="status" className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-800">
          Read-only: this test has already started, or your role is view-only. Edits here can&apos;t be saved.
        </p>
      )}
      {state.error && (
        <p role="alert" className="bg-red-50 border-b border-red-200 px-4 py-2 text-xs text-red-700">
          {state.error}
        </p>
      )}

      {/* ---- Editor body ---- */}
      <div className="flex-1 flex min-h-0">
        {state.mode === 'live' ? (
          <LiveEditor
            targetUrl={targetUrl}
            device={state.device}
            testDevice={testDevice}
            changes={state.changes}
            onAddChange={addChange}
          />
        ) : (
          <CanvasEditor
            targetUrl={targetUrl}
            device={state.device}
            testDevice={testDevice}
            changes={state.changes}
            onAddChange={addChange}
          />
        )}
      </div>
    </div>
  );
}
