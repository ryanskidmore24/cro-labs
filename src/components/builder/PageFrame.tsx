'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BuilderChange, DevicePreview, ElementSelection } from './types';
import { DEVICE_WIDTHS } from './types';
import UnlockStore from './UnlockStore';

interface PageFrameProps {
  targetUrl: string;
  device: DevicePreview;
  changes: BuilderChange[];
  onSelect: (selection: ElementSelection | null) => void;
  onUnlock?: () => void;
}

/**
 * The store page with the variant's changes applied, in a sandboxed frame.
 * snippets/editor-frame.ts runs inside it; the two only exchange messages.
 */
export default function PageFrame({ targetUrl, device, changes, onSelect, onUnlock }: PageFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  /** The changes the frame shows, or null until it is ready to receive any. */
  const shown = useRef<BuilderChange[] | null>(null);
  const latest = useRef(changes);
  const [loaded, setLoaded] = useState(false);
  const [reloads, setReloads] = useState(0);
  const [locked, setLocked] = useState(false);

  const send = useCallback((list: BuilderChange[]) => {
    // '*' because a sandboxed frame has no address of its own to name
    for (const change of list) iframeRef.current?.contentWindow?.postMessage({ type: 'apply-change', change }, '*');
  }, []);

  useEffect(() => {
    latest.current = changes;
    if (!shown.current) return;
    if (shown.current.every((change, i) => change === changes[i])) {
      send(changes.slice(shown.current.length));
      shown.current = changes;
    } else {
      // Undo: changes can't be reversed in place, so start from a fresh page
      shown.current = null;
      setLoaded(false);
      setReloads((n) => n + 1);
    }
  }, [changes, send]);

  useEffect(() => {
    function handleMessage(e: MessageEvent) {
      if (e.source !== iframeRef.current?.contentWindow) return;
      if (e.data?.type === 'ready') {
        onSelect(null);
        setLoaded(true);
        shown.current = latest.current;
        send(latest.current);
      } else if (e.data?.type === 'store-locked') {
        setLocked(true);
      } else if (e.data?.type === 'selection-cleared') {
        onSelect(null);
      } else if (e.data?.type === 'element-selected') {
        const { selector, tagName, textContent, hasChildElements, styles, attributes } = e.data;
        onSelect({ selector, tagName, textContent, hasChildElements, styles, attributes });
      }
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onSelect, send]);

  return (
    <div
      className="relative bg-white shadow-lg rounded-lg overflow-hidden transition-all duration-300"
      style={{ width: DEVICE_WIDTHS[device], maxWidth: '100%' }}
    >
      <iframe
        key={reloads}
        ref={iframeRef}
        src={`/api/proxy?url=${encodeURIComponent(targetUrl)}`}
        className="w-full border-0"
        style={{ height: 'calc(100vh - 140px)' }}
        onLoad={() => setLoaded(true)}
        // Never add allow-same-origin: the store's scripts would then run as this app
        sandbox="allow-scripts allow-forms"
        title="Store page preview"
      />
      {locked && (
        <UnlockStore
          targetUrl={targetUrl}
          onUnlock={() => {
            setLocked(false);
            setLoaded(false);
            setReloads((n) => n + 1);
            onUnlock?.();
          }}
        />
      )}
      {!loaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-100/80">
          <div className="flex flex-col items-center gap-3">
            <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-gray-600">Loading storefront...</p>
          </div>
        </div>
      )}
    </div>
  );
}
