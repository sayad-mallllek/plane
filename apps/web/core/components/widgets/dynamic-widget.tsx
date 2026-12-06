"use client";

import React, { useEffect, useRef, useState, type ComponentType } from "react";
import { useParams } from "next/navigation";
import { initializeSDK } from "@mateusseiboth/widgets-aviao";
import { loadPluginModule } from "@/lib/plugin-module-runtime";
import { widgetRegistry } from "@/services/widget-registry.service";

interface DynamicWidgetProps {
  widgetId: string;
  props?: Record<string, unknown>;
}

type WidgetModule = { default: ComponentType<Record<string, unknown>> };

type State =
  | { phase: "loading" }
  | { phase: "ready"; Component: ComponentType<Record<string, unknown>> }
  | { phase: "error"; message: string };

export const DynamicWidget: React.FC<DynamicWidgetProps> = ({ widgetId, props = {} }) => {
  const [state, setState] = useState<State>({ phase: "loading" });
  const loadedId = useRef<string | null>(null);
  // The SDK sends the open workspace on every call: the gateway requires workspace_slug.
  const workspaceSlug = useParams().workspaceSlug?.toString();

  useEffect(() => {
    const key = `${widgetId}:${workspaceSlug ?? ""}`;
    if (loadedId.current === key) return;
    loadedId.current = key;

    let cancelled = false;

    (async () => {
      try {
        const widget = await widgetRegistry.fetchWidget(widgetId);

        if (widget.status !== "ACTIVE") {
          throw new Error(`The widget "${widget.name}" is disabled. Ask an administrator to enable it.`);
        }

        // The SDK is part of the web project: it initializes with the widgetId before running the bundle
        initializeSDK({
          baseUrl: window.location.origin,
          widgetId,
          workspaceSlug,
        });

        const url = widgetRegistry.resolveAssetUrl(widget);
        // Same loader as the plugins: react, react/jsx-runtime and the SDK come from the host,
        // so the widget hooks use the home React and the already-initialized SDK.
        const mod = (await loadPluginModule(url)) as unknown as WidgetModule;

        if (cancelled) return;
        if (!mod?.default || typeof mod.default !== "function") {
          throw new Error("The widget package must export a React component as default.");
        }

        setState({ phase: "ready", Component: mod.default });
      } catch (e: any) {
        if (!cancelled) setState({ phase: "error", message: e?.message ?? "Failed to load the widget." });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [widgetId, workspaceSlug]);

  if (state.phase === "loading") return <WidgetSkeleton />;
  if (state.phase === "error") return <WidgetErrorFallback message={state.message} widgetId={widgetId} />;

  const { Component } = state;
  return (
    <React.Suspense fallback={<WidgetSkeleton />}>
      <WidgetErrorBoundary widgetId={widgetId}>
        <Component {...props} />
      </WidgetErrorBoundary>
    </React.Suspense>
  );
};

// ── Sub-componentes ───────────────────────────────────────────────────────────

const WidgetSkeleton: React.FC = () => (
  <div aria-hidden className="min-h-30 animate-pulse rounded-xl bg-layer-1 dark:bg-layer-2" />
);

const WidgetErrorFallback: React.FC<{ message: string; widgetId: string }> = ({ message, widgetId }) => (
  <div
    role="alert"
    className="flex flex-col items-center justify-center rounded-xl border border-danger-subtle bg-danger-subtle p-6 text-center"
  >
    <p className="text-13 font-medium text-danger-primary">Could not load the widget.</p>
    <p className="mt-1 text-12 text-secondary">{message}</p>
    <p className="font-mono mt-2 text-11 text-tertiary">{widgetId}</p>
  </div>
);

class WidgetErrorBoundary extends React.Component<
  { widgetId: string; children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { widgetId: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: "" };
  }

  static getDerivedStateFromError(e: Error) {
    return { hasError: true, error: e.message };
  }

  render() {
    if (this.state.hasError) {
      return <WidgetErrorFallback message={this.state.error} widgetId={this.props.widgetId} />;
    }
    return this.props.children;
  }
}
