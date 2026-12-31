'use client';

import type { DeviceTarget } from '@prisma/client';
import { useState } from 'react';
import { v4 as uuid } from 'uuid';
import { MousePointerClick, Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import type { BuilderChange, ComponentTemplate, DevicePreview, ElementSelection } from './types';
import ComponentLibrary from './ComponentLibrary';
import ElementEditor from './ElementEditor';
import PageFrame from './PageFrame';

// ============================================================
// LiveEditor — shows the store page and lets the user click an
// element to select and edit it.
// ============================================================

interface LiveEditorProps {
  targetUrl: string;
  device: DevicePreview;
  testDevice: DeviceTarget;
  changes: BuilderChange[];
  onAddChange: (change: BuilderChange) => void;
}

export default function LiveEditor({ targetUrl, device, testDevice, changes, onAddChange }: LiveEditorProps) {
  const [selection, setSelection] = useState<ElementSelection | null>(null);
  const [showComponents, setShowComponents] = useState(false);

  function handleMoveElement(direction: 'up' | 'down') {
    if (selection) onAddChange({ id: uuid(), selector: selection.selector, action: 'move_sibling', direction });
  }

  function handleDeleteElement() {
    if (selection) onAddChange({ id: uuid(), selector: selection.selector, action: 'delete' });
  }

  function handleInsertComponent(
    template: ComponentTemplate,
    resolvedProps: Record<string, string | number | boolean>,
  ) {
    onAddChange({
      id: uuid(),
      selector: selection?.selector ?? 'body',
      action: 'insert',
      html: template.buildHTML(resolvedProps),
      position: selection ? 'after' : 'append',
    });
    setShowComponents(false);
  }

  return (
    <div className="flex flex-1 min-w-0 min-h-0">
      {/* Component library sidebar (togglable) */}
      {showComponents && (
        <div className="w-72 border-r border-gray-200 bg-white overflow-hidden flex flex-col">
          <ComponentLibrary testDevice={testDevice} onInsert={handleInsertComponent} />
        </div>
      )}

      {/* Center: iframe container */}
      <div className="flex-1 min-w-0 flex flex-col items-center bg-gray-100 overflow-auto p-4">
        {/* Quick action bar */}
        <div className="flex items-center gap-2 mb-3">
          <button
            onClick={() => setShowComponents(!showComponents)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              showComponents
                ? 'bg-blue-50 border-blue-300 text-blue-700'
                : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'
            }`}
          >
            <Plus size={14} /> Components
          </button>
          {selection && (
            <>
              <button
                onClick={() => handleMoveElement('up')}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-md hover:bg-gray-50"
              >
                <ArrowUp size={14} /> Move Up
              </button>
              <button
                onClick={() => handleMoveElement('down')}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-md hover:bg-gray-50"
              >
                <ArrowDown size={14} /> Move Down
              </button>
              <button
                onClick={handleDeleteElement}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-red-50 text-red-600 border border-red-200 rounded-md hover:bg-red-100"
              >
                <Trash2 size={14} /> Delete
              </button>
            </>
          )}
        </div>

        <PageFrame targetUrl={targetUrl} device={device} changes={changes} onSelect={setSelection} />
      </div>

      {/* Right sidebar: element editor */}
      {selection && (
        <ElementEditor
          key={selection.selector}
          selection={selection}
          onApplyChange={onAddChange}
          onClose={() => setSelection(null)}
        />
      )}

      {/* Empty state when nothing selected */}
      {!selection && !showComponents && (
        <div className="w-64 border-l border-gray-200 bg-white flex flex-col items-center justify-center p-6 text-center">
          <MousePointerClick size={32} className="text-gray-300 mb-3" />
          <p className="text-sm font-medium text-gray-500">Click an element</p>
          <p className="text-xs text-gray-400 mt-1">
            Hover over elements in the preview to highlight them, then click to select and edit.
          </p>
        </div>
      )}
    </div>
  );
}
