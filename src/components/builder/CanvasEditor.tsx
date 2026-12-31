'use client';

import type { DeviceTarget } from '@prisma/client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DndProvider, useDrag, useDrop } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { v4 as uuid } from 'uuid';
import { GripVertical, Trash2 } from 'lucide-react';
import type { BuilderChange, ComponentTemplate, PropValues, DevicePreview, ElementSelection, SectionBlock } from './types';
import ComponentLibrary from './ComponentLibrary';
import { placeFor, renderComponent } from './templates';
import ElementEditor from './ElementEditor';
import PageFrame from './PageFrame';
import { listSections } from './sections';

// ============================================================
// CanvasEditor — reorder, remove and add whole sections of the page.
// The section list is always worked out from the page plus the saved
// changes, so it can't drift from what visitors will see.
// ============================================================

const ITEM_TYPE = 'SECTION_BLOCK';

interface CanvasEditorProps {
  targetUrl: string;
  device: DevicePreview;
  testDevice: DeviceTarget;
  changes: BuilderChange[];
  onAddChange: (change: BuilderChange) => void;
}

type PageState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; html: string };

export default function CanvasEditor({ targetUrl, device, testDevice, changes, onAddChange }: CanvasEditorProps) {
  const [page, setPage] = useState<PageState>({ status: 'loading' });
  const [unlocks, setUnlocks] = useState(0);
  const [selection, setSelection] = useState<ElementSelection | null>(null);
  const [tab, setTab] = useState<'sections' | 'components'>('sections');

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/proxy?url=${encodeURIComponent(targetUrl)}&raw=1`, { signal: controller.signal })
      .then(async (res) => setPage(res.ok ? { status: 'ready', html: await res.text() } : { status: 'error' }))
      .catch(() => {
        if (!controller.signal.aborted) setPage({ status: 'error' });
      });
    return () => controller.abort();
  }, [targetUrl, unlocks]);

  const sections = useMemo(
    () => (page.status === 'ready' ? listSections(page.html, changes) : []),
    [page, changes],
  );

  function handleInsertComponent(
    template: ComponentTemplate,
    resolvedProps: PropValues,
  ) {
    onAddChange({
      id: uuid(),
      ...placeFor(template),
      action: 'insert',
      html: `<div data-cro-component="${template.name}">${renderComponent(template, resolvedProps)}</div>`,
    });
    setTab('sections');
  }

  function handleMove(from: number, to: number) {
    if (from === to) return;
    onAddChange({
      id: uuid(),
      selector: sections[from].selector,
      action: 'move',
      targetSelector: sections[to].selector,
      position: from < to ? 'after' : 'before',
    });
  }

  return (
    <div className="flex flex-1 min-w-0 min-h-0">
      <div className="w-72 border-r border-gray-200 bg-white flex flex-col overflow-hidden">
        <div className="flex border-b border-gray-200">
          {(['sections', 'components'] as const).map((id) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex-1 py-2 text-xs font-medium capitalize transition-colors ${
                tab === id ? 'text-blue-600 border-b-2 border-blue-600' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {id}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto">
          {tab === 'components' ? (
            <ComponentLibrary testDevice={testDevice} onInsert={handleInsertComponent} />
          ) : page.status === 'loading' ? (
            <p className="p-4 text-xs text-gray-500">Reading the page…</p>
          ) : page.status === 'error' ? (
            <p role="alert" className="p-4 text-xs text-red-600">The page could not be loaded.</p>
          ) : sections.length === 0 ? (
            <p className="p-4 text-xs text-gray-500">No sections found on this page.</p>
          ) : (
            <DndProvider backend={HTML5Backend}>
              <p className="px-3 pt-3 text-xs text-gray-500">Drag a section onto another to move it there.</p>
              <ul className="p-2 space-y-1">
                {sections.map((section, index) => (
                  <SectionRow
                    key={section.selector}
                    section={section}
                    index={index}
                    onMove={handleMove}
                    onDelete={() => onAddChange({ id: uuid(), selector: section.selector, action: 'delete' })}
                  />
                ))}
              </ul>
            </DndProvider>
          )}
        </div>
      </div>

      <div className="flex-1 min-w-0 bg-gray-100 overflow-auto p-4 flex flex-col items-center">
        <PageFrame
          targetUrl={targetUrl}
          device={device}
          changes={changes}
          onSelect={setSelection}
          onUnlock={() => setUnlocks((n) => n + 1)}
        />
      </div>

      {selection && (
        <ElementEditor
          key={selection.selector}
          selection={selection}
          onApplyChange={onAddChange}
          onClose={() => setSelection(null)}
        />
      )}
    </div>
  );
}

interface SectionRowProps {
  section: SectionBlock;
  index: number;
  onMove: (from: number, to: number) => void;
  onDelete: () => void;
}

function SectionRow({ section, index, onMove, onDelete }: SectionRowProps) {
  const ref = useRef<HTMLLIElement>(null);
  const [{ isDragging }, drag] = useDrag({
    type: ITEM_TYPE,
    item: { index },
    collect: (monitor) => ({ isDragging: monitor.isDragging() }),
  });
  const [{ isOver }, drop] = useDrop({
    accept: ITEM_TYPE,
    drop: (item: { index: number }) => onMove(item.index, index),
    collect: (monitor) => ({ isOver: monitor.isOver() }),
  });

  useEffect(() => {
    drag(drop(ref));
  }, [drag, drop]);

  return (
    <li
      ref={ref}
      title={section.selector}
      className={`flex items-center gap-2 px-2 py-2 rounded-md text-sm text-gray-700 cursor-grab hover:bg-gray-50 ${
        isDragging ? 'opacity-30' : ''
      } ${isOver ? 'ring-2 ring-blue-500' : ''}`}
    >
      <GripVertical size={14} className="text-gray-400 shrink-0" />
      <span className="flex-1 truncate">{section.label}</span>
      {section.isCustomComponent && (
        <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded-full">CRO</span>
      )}
      <button onClick={onDelete} aria-label={`Delete ${section.label}`} className="p-0.5 text-gray-400 hover:text-red-500">
        <Trash2 size={12} />
      </button>
    </li>
  );
}
