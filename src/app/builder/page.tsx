'use client';

import type { DeviceTarget } from '@prisma/client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import VisualBuilder from '@/components/builder/VisualBuilder';
import type { BuilderChange, DomChange } from '@/components/builder/types';

// ============================================================
// /builder?testId=…&url=…[&variantId=…]
// Full-screen visual editor. Without variantId it opens the test's
// first variant.
// ============================================================

interface LoadedVariant {
  variant: { id: string; name: string; domChanges: DomChange[] | null };
  testName: string;
  deviceTarget: DeviceTarget;
  editable: boolean;
}

function BuilderInner() {
  const params = useSearchParams();
  const testId = params.get('testId') ?? '';
  const variantId = params.get('variantId');
  const url = params.get('url') ?? '';

  const [data, setData] = useState<LoadedVariant | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!testId) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ testId, ...(variantId && { variantId }) });
    fetch(`/api/variants?${query}`, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json();
        if (res.ok) setData(body);
        else setError(body.error ?? 'The variant could not be loaded.');
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('The variant could not be loaded.');
      });
    return () => controller.abort();
  }, [testId, variantId]);

  if (!testId || !url) {
    return <Message title="Choose a test to edit" text="Open a test and select “Edit in Builder”." />;
  }
  if (error) return <Message title="The builder could not open" text={error} />;
  if (!data) return <Spinner />;

  const domChanges: BuilderChange[] = (data.variant.domChanges ?? []).map((change, i) => ({
    ...change,
    id: change.id ?? `saved-${i}`,
  }));
  return (
    <VisualBuilder
      key={data.variant.id}
      testId={testId}
      testName={data.testName}
      targetUrl={url}
      testDevice={data.deviceTarget}
      variant={{ id: data.variant.id, name: data.variant.name, domChanges }}
      editable={data.editable}
    />
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex items-center justify-center h-screen bg-gray-50">
      <div className="text-center max-w-md">
        <h1 className="text-xl font-semibold text-gray-900 mb-2">{title}</h1>
        <p className="text-sm text-gray-600 mb-4">{text}</p>
        <Link href="/tests" className="text-sm text-blue-600 hover:underline">
          Go to tests
        </Link>
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <div className="flex items-center justify-center h-screen bg-gray-50">
      <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

export default function BuilderPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <BuilderInner />
    </Suspense>
  );
}
