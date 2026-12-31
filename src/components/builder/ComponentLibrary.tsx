'use client';

import React, { useState } from 'react';
import {
  ShoppingCart,
  Shield,
  Clock,
  Star,
  ChevronDown,
  ChevronRight,
  Megaphone,
  HelpCircle,
  X as XIcon,
  ArrowUpRight,
} from 'lucide-react';
import type { DeviceTarget } from '@prisma/client';
import { componentsFor, CRO_COMPONENTS, problemWith } from './templates';
import type { ComponentTemplate, ComponentCategory, ComponentProp, PropValues } from './types';


const DEVICE_LABEL = { ALL: 'All devices', MOBILE: 'Mobile only', DESKTOP: 'Desktop only' } as const;

const TEST_LABEL: Record<DeviceTarget, string> = {
  ALL: 'This test runs on all devices.',
  MOBILE: 'This test runs on phones only.',
  DESKTOP: 'This test runs on desktop only.',
  TABLET: 'This test runs on tablets only.',
};

// ============================================================
// Category metadata
// ============================================================

const CATEGORY_META: Record<ComponentCategory, { label: string; icon: React.ReactNode }> = {
  conversion: { label: 'Conversion', icon: <ShoppingCart size={16} /> },
  trust: { label: 'Trust', icon: <Shield size={16} /> },
  urgency: { label: 'Urgency', icon: <Clock size={16} /> },
  navigation: { label: 'Navigation', icon: <Megaphone size={16} /> },
  content: { label: 'Content', icon: <HelpCircle size={16} /> },
  'social-proof': { label: 'Social Proof', icon: <Star size={16} /> },
};

// ============================================================
// Component Library Panel
// ============================================================

interface ComponentLibraryProps {
  /** The devices the test runs on. */
  testDevice: DeviceTarget;
  onInsert: (template: ComponentTemplate, resolvedProps: PropValues) => void;
}

export default function ComponentLibrary({ testDevice, onInsert }: ComponentLibraryProps) {
  const [configuringTemplate, setConfiguringTemplate] = useState<ComponentTemplate | null>(null);
  const [propValues, setPropValues] = useState<PropValues>({});

  const offered = componentsFor(testDevice);
  const left = CRO_COMPONENTS.filter((c) => !offered.includes(c));
  const categories = (Object.keys(CATEGORY_META) as ComponentCategory[]).filter((cat) => offered.some((c) => c.category === cat));
  const [expandedCategory, setExpandedCategory] = useState<ComponentCategory | null>(categories[0]);

  function openConfigurator(tpl: ComponentTemplate) {
    const defaults: PropValues = {};
    tpl.configurableProps.forEach((p) => {
      defaults[p.name] = p.defaultValue;
    });
    setPropValues(defaults);
    setConfiguringTemplate(tpl);
  }

  const problem = configuringTemplate && problemWith(configuringTemplate, propValues);

  function handleInsert() {
    if (!configuringTemplate || problem) return;
    onInsert(configuringTemplate, propValues);
    setConfiguringTemplate(null);
  }

  // ---- Configurator overlay ----
  if (configuringTemplate) {
    return (
      <div className="flex flex-col h-full">
        <div className="flex items-center justify-between p-3 border-b border-gray-200">
          <h3 className="text-sm font-semibold text-gray-900 truncate">{configuringTemplate.name}</h3>
          <button onClick={() => setConfiguringTemplate(null)} className="p-1 hover:bg-gray-100 rounded">
            <XIcon size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          <p className="text-xs text-gray-500">{configuringTemplate.description}</p>
          {configuringTemplate.configurableProps.map((prop) => (
            <PropField
              key={prop.name}
              prop={prop}
              value={propValues[prop.name]}
              onChange={(v) => setPropValues((prev) => ({ ...prev, [prop.name]: v }))}
            />
          ))}
        </div>

        <div className="p-3 border-t border-gray-200">
          {problem && <p role="status" className="mb-2 text-xs text-gray-600">{problem}</p>}
          <button
            onClick={handleInsert}
            disabled={problem !== null}
            className="disabled:opacity-50 disabled:cursor-not-allowed w-full bg-blue-600 text-white text-sm font-medium py-2 rounded-md hover:bg-blue-700 transition-colors"
          >
            Insert Component
          </button>
        </div>
      </div>
    );
  }

  // ---- Category list ----
  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-gray-200">
        <h3 className="text-sm font-semibold text-gray-900">Component Library</h3>
        <p className="text-xs text-gray-500 mt-0.5">Click to add a component. {TEST_LABEL[testDevice]}</p>
      </div>

      <div className="flex-1 overflow-y-auto">
        {categories.map((cat) => {
          const meta = CATEGORY_META[cat];
          const items = offered.filter((c) => c.category === cat);
          const isOpen = expandedCategory === cat;

          return (
            <div key={cat}>
              <button
                onClick={() => setExpandedCategory(isOpen ? null : cat)}
                className="w-full flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 border-b border-gray-100"
              >
                {meta.icon}
                <span className="flex-1 text-left">{meta.label}</span>
                <span className="text-xs text-gray-400">{items.length}</span>
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>

              {isOpen && (
                <div className="bg-gray-50/50">
                  {items.map((tpl) => (
                    <div
                      key={tpl.id}
                      onClick={() => openConfigurator(tpl)}
                      className="flex items-start gap-3 px-3 py-2.5 cursor-pointer hover:bg-blue-50 border-b border-gray-100 group"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-sm font-medium text-gray-800">{tpl.name}</span>
                          <span className="text-[10px] font-medium text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                            {DEVICE_LABEL[tpl.device]}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 mt-1">{tpl.description}</p>
                      </div>
                      <ArrowUpRight size={14} className="mt-0.5 text-gray-300 group-hover:text-blue-500 shrink-0" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {left.length > 0 && (
          <div className="p-3 text-xs text-gray-500">
            <p className="font-medium text-gray-700">Not offered for this test</p>
            <ul className="mt-1 space-y-1">
              {left.map((c) => <li key={c.id}>{c.name}: {DEVICE_LABEL[c.device].toLowerCase()}</li>)}
            </ul>
            <p className="mt-2">To use one, create a test for that device.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Single prop field renderer
// ============================================================

function PropField({
  prop,
  value,
  onChange,
}: {
  prop: ComponentProp;
  value: string | number | boolean;
  onChange: (v: string | number | boolean) => void;
}) {
  const id = `prop-${prop.name}`;

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-gray-600 mb-1">
        {prop.label}
        {prop.type === 'text' && !prop.required && <span className="font-normal text-gray-500"> (optional)</span>}
      </label>
      {prop.type === 'text' || prop.type === 'datetime' ? (
        <input
          id={id}
          type={prop.type === 'datetime' ? 'datetime-local' : 'text'}
          placeholder={prop.placeholder}
          maxLength={500}
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
          className="w-full border border-gray-300 rounded-md px-2.5 py-1.5 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-none"
        />
      ) : prop.type === 'color' ? (
        <div className="flex items-center gap-2">
          <input
            id={id}
            type="color"
            value={String(value)}
            onChange={(e) => onChange(e.target.value)}
            className="w-8 h-8 rounded border border-gray-300 cursor-pointer"
          />
          <input
            type="text"
            value={String(value)}
            onChange={(e) => onChange(e.target.value)}
            className="flex-1 border border-gray-300 rounded-md px-2.5 py-1.5 text-sm font-mono focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-none"
          />
        </div>
      ) : prop.type === 'boolean' ? (
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            id={id}
            type="checkbox"
            checked={Boolean(value)}
            onChange={(e) => onChange(e.target.checked)}
            className="rounded border-gray-300"
          />
          <span className="text-sm text-gray-700">{value ? 'Yes' : 'No'}</span>
        </label>
      ) : prop.type === 'select' ? (
        <select
          id={id}
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
          className="w-full border border-gray-300 rounded-md px-2.5 py-1.5 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-none"
        >
          {prop.options?.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      ) : null}
      {prop.help && <p className="mt-1 text-xs text-gray-500">{prop.help}</p>}
    </div>
  );
}
