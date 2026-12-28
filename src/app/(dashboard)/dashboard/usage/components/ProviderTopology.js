"use client";

import { useMemo, useState, useEffect, useCallback, useRef } from "react";
import Image from "next/image";
import VelaIcon from "@/shared/components/VelaIcon";
import PropTypes from "prop-types";
import {
  ReactFlow,
  Handle,
  Position,
  Controls,
  BaseEdge,
  getBezierPath,
  useStore,
  useUpdateNodeInternals,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AI_PROVIDERS } from "@/shared/constants/providers";
import { getProviderIconSrc, markProviderIconMissing } from "@/shared/utils/providerIcon";

// Energy orbs + electric sparks along active edges
const KAME_PARTICLE_COUNT = 3;
const SPARK_COUNT = 2;
const FIT_OPTIONS = { padding: 0.34, duration: 200 };

function getProviderConfig(providerId) {
  return AI_PROVIDERS[providerId] || { color: "#6b7280", name: providerId };
}

function getProviderImageUrl(providerId) {
  return getProviderIconSrc(providerId);
}

// Custom provider node - rectangle with image + name
function ProviderNode({ data }) {
  const { label, color, imageUrl, textIcon, active } = data;
  const [imgError, setImgError] = useState(false);
  return (
    <div
      className="flex items-center gap-3 px-4 py-3 rounded-2xl border backdrop-blur-md transition-[border-color,box-shadow,transform] duration-300"
      style={{
        backgroundColor: active ? "color-mix(in srgb, var(--color-surface) 92%, var(--color-primary) 8%)" : "color-mix(in srgb, var(--color-surface) 88%, transparent)",
        borderColor: active ? "var(--color-brand-400)" : "rgba(196, 152, 188, 0.28)",
        boxShadow: active
          ? "0 0 0 3px rgba(180, 99, 152, 0.16), 0 10px 28px -8px rgba(180, 99, 152, 0.42)"
          : "0 8px 20px -10px rgba(0, 0, 0, 0.35)",
        minWidth: "168px",
      }}
    >
      <Handle type="target" position={Position.Top} id="top" className="!bg-transparent !border-0 !w-0 !h-0" />
      <Handle type="target" position={Position.Bottom} id="bottom" className="!bg-transparent !border-0 !w-0 !h-0" />
      <Handle type="target" position={Position.Left} id="left" className="!bg-transparent !border-0 !w-0 !h-0" />
      <Handle type="target" position={Position.Right} id="right" className="!bg-transparent !border-0 !w-0 !h-0" />

      {/* Provider icon */}
      <div
        className="w-8 h-8 rounded-md flex items-center justify-center shrink-0"
        style={{ backgroundColor: `${color}15` }}
      >
        {imageUrl && !imgError ? (
          <Image
            src={imageUrl}
            width={24}
            height={24}
            unoptimized
            alt={label}
            className="w-6 h-6 rounded-sm object-contain"
            loading="lazy"
            decoding="async"
            onError={() => {
              const m = imageUrl?.match(/^\/providers\/([^/]+)\.png$/i);
              if (m) markProviderIconMissing(m[1]);
              setImgError(true);
            }}
          />
        ) : (
          <span className="text-sm font-bold" style={{ color }}>{textIcon}</span>
        )}
      </div>

      {/* Provider name */}
      <span className="text-sm font-medium truncate" style={{ color: active ? color : "var(--color-text-main)" }}>
        {label}
      </span>
      <span className="sr-only">{active ? "Active" : "Idle"}</span>

      {/* Active indicator */}
      {active && (
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-60" style={{ backgroundColor: color }} />
          <span className="relative inline-flex h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
        </span>
      )}
    </div>
  );
}

ProviderNode.propTypes = {
  data: PropTypes.object.isRequired,
};

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  return reduced;
}

// Center Vela node — calm rose-orchid halo matching Vela identity
function RouterNode({ data }) {
  const powering = (data.activeCount || 0) > 0;
  return (
    <div
      className={`relative z-[1] flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-2xl border min-w-[152px] backdrop-blur-md ${
        powering
          ? "topology-router-core border-[#cf8ab7] bg-gradient-to-br from-[#b46398]/30 via-[#9370cc]/20 to-[#f4eef5]/10"
          : "border-[#cf8ab7]/40 bg-gradient-to-br from-surface/95 to-bg-alt/95 shadow-[0_0_24px_-6px_rgba(180,99,152,0.32)]"
      }`}
    >
      {powering && <span aria-hidden className="topology-router-aura" />}
      <Handle type="source" position={Position.Top} id="top" className="!bg-transparent !border-0 !w-0 !h-0" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!bg-transparent !border-0 !w-0 !h-0" />
      <Handle type="source" position={Position.Left} id="left" className="!bg-transparent !border-0 !w-0 !h-0" />
      <Handle type="source" position={Position.Right} id="right" className="!bg-transparent !border-0 !w-0 !h-0" />

      <VelaIcon size={30} className={`rounded-xl ring-2 ring-[#cf8ab7]/40 ${powering ? "topology-router-icon" : ""}`} />
      <div className="flex flex-col leading-tight">
        <span className={`text-sm font-semibold tracking-tight ${powering ? "topology-router-label text-[#f4eef5]" : "text-text-main"}`}>
          Vela Hub
        </span>
        <span className="text-[10px] uppercase tracking-wider text-text-muted">
          {powering ? `${data.activeCount} active` : "gateway"}
        </span>
      </div>
    </div>
  );
}

RouterNode.propTypes = {
  data: PropTypes.object.isRequired,
};

// Active: soft glass glow + flowing light. Idle/error: solid BaseEdge.
function TopologyEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  data,
}) {
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const active = !!data?.active;
  const reduceMotion = !!data?.reduceMotion;
  const stroke = style.stroke || "var(--color-border)";
  const gradientId = `topology-gradient-${id}`;

  if (!active) {
    return <BaseEdge id={id} path={edgePath} style={{ ...style, stroke }} />;
  }

  return (
    <g className="topology-edge-electric">
      <defs>
        <linearGradient
          id={gradientId}
          gradientUnits="userSpaceOnUse"
          x1={sourceX}
          y1={sourceY}
          x2={targetX}
          y2={targetY}
        >
          <stop offset="0%" stopColor="#a85a8e" />
          <stop offset="52%" stopColor="#cf8ab7" />
          <stop offset="100%" stopColor="#b69cf0" />
        </linearGradient>
      </defs>
      {/* Outer glow */}
      <path
        d={edgePath}
        fill="none"
        stroke={`url(#${gradientId})`}
        strokeWidth={9}
        strokeOpacity={0.28}
        strokeLinecap="round"
        className={reduceMotion ? undefined : "topology-edge-halo"}
      />
      {/* Mid beam */}
      <path
        d={edgePath}
        fill="none"
        stroke={`url(#${gradientId})`}
        strokeWidth={4}
        strokeOpacity={0.9}
        strokeLinecap="round"
        className={reduceMotion ? undefined : "topology-edge-plasma"}
      />
      {/* Pearl core */}
      <BaseEdge
        id={id}
        path={edgePath}
        style={{ stroke: "#fdf6fb", strokeWidth: 2, opacity: 0.95 }}
        className={reduceMotion ? undefined : "topology-edge-kame"}
      />
      {!reduceMotion && (
        <>
          {Array.from({ length: KAME_PARTICLE_COUNT }, (_, i) => (
            <circle
              key={`${id}-p-${i}`}
              r={i % 2 === 0 ? 3.5 : 2.2}
              fill={i % 3 === 0 ? "#f4e1ee" : i % 3 === 1 ? "#c4b5fd" : "#ffffff"}
              opacity={0.95}
            >
              <animateMotion dur={`${0.75 + i * 0.14}s`} repeatCount="indefinite" path={edgePath} begin={`${i * 0.16}s`} />
            </circle>
          ))}
          {Array.from({ length: SPARK_COUNT }, (_, i) => (
            <circle key={`${id}-s-${i}`} r={1.8} fill="#fdf2f8" opacity={0}>
              <animate
                attributeName="opacity"
                values="0;0.9;0;0;0.75;0"
                dur={`${0.85 + (i % 3) * 0.18}s`}
                begin={`${i * 0.14}s`}
                repeatCount="indefinite"
              />
              <animateMotion dur={`${0.62 + i * 0.1}s`} repeatCount="indefinite" path={edgePath} begin={`${i * 0.18}s`} />
            </circle>
          ))}
        </>
      )}
    </g>
  );
}

TopologyEdge.propTypes = {
  id: PropTypes.string,
  sourceX: PropTypes.number,
  sourceY: PropTypes.number,
  targetX: PropTypes.number,
  targetY: PropTypes.number,
  sourcePosition: PropTypes.string,
  targetPosition: PropTypes.string,
  style: PropTypes.object,
  data: PropTypes.object,
};

const nodeTypes = { provider: ProviderNode, router: RouterNode };
const edgeTypes = { topology: TopologyEdge };

// Grace period before forcing a DOM re-measure of nodes xyflow lost track of.
const REMEASURE_DELAY_MS = 250;

// Ids of rendered nodes that xyflow has no handle bounds for (= not measured).
const unmeasuredNodeIds = (s) => {
  const ids = [];
  s.nodeLookup.forEach((n) => {
    if (!n.hidden && !n.internals.handleBounds) ids.push(n.id);
  });
  return ids.join(",");
};

// Safety net, rendered inside <ReactFlow>. xyflow re-measures a node only when
// its ResizeObserver reports a size change. When it drops a node's measurement
// right after that observer already reported the current size, nothing ever
// fires again: the node stays `visibility: hidden` and its edges are never
// drawn, while the DOM element itself has a perfectly good size. Seen as
// "canvas blank, only the Vela chip comes back on a request" (the router's
// badge changes its size; provider chips never change size). If nodes are
// still unmeasured after a short grace period, measure them straight from the
// DOM instead of waiting for a resize that will not come.
function MeasurementGuard() {
  const missing = useStore(unmeasuredNodeIds);
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => {
    if (!missing) return undefined;
    const id = setTimeout(() => updateNodeInternals(missing.split(",")), REMEASURE_DELAY_MS);
    return () => clearTimeout(id);
  }, [missing, updateNodeInternals]);
  return null;
}

// Place N nodes evenly along an ellipse around the router center.
function buildLayout(providers, activeSet, errorSet, reduceMotion = false) {
  const nodeW = 190;
  const nodeH = 56;
  const routerW = 160;
  const routerH = 60;
  const nodeGap = 28;

  const count = providers.length;

  // Compute rx so arc spacing between nodes >= nodeW + nodeGap
  const minRx = ((nodeW + nodeGap) * count) / (2 * Math.PI);
  const rx = Math.max(275, minRx);
  const ry = Math.max(160, rx * 0.54);
  if (count === 0) {
    return {
      nodes: [{ id: "router", type: "router", position: { x: 0, y: 0 }, data: { activeCount: 0 }, draggable: false }],
      edges: [],
    };
  }

  const nodes = [];
  const edges = [];

  nodes.push({
    id: "router",
    type: "router",
    position: { x: -routerW / 2, y: -routerH / 2 },
    data: { activeCount: activeSet.size },
    draggable: false,
  });

  const edgeStyle = (active, error) => {
    if (error) return { stroke: "#f43f5e", strokeWidth: 2.5, opacity: 0.95 };
    if (active) return { stroke: "#cf8ab7", strokeWidth: 3, opacity: 1 };
    return { stroke: "rgba(196, 148, 184, 0.48)", strokeWidth: 1.75, strokeDasharray: "5 5", opacity: 0.9 };
  };

  providers.forEach((p, i) => {
    const config = getProviderConfig(p.provider);
    const active = activeSet.has(p.provider?.toLowerCase());
    const error = !active && errorSet.has(p.provider?.toLowerCase());
    const nodeId = `provider-${p.provider}`;
    const data = {
      label: (config.name !== p.provider ? config.name : null) || p.nodeName || p.name || p.provider,
      color: config.color || "#6b7280",
      imageUrl: getProviderImageUrl(p.provider),
      textIcon: config.textIcon || (p.provider || "?").slice(0, 2).toUpperCase(),
      active,
    };

    // Distribute evenly starting from top (−π/2), clockwise
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
    const cx = rx * Math.cos(angle);
    const cy = ry * Math.sin(angle);

    // Pick router handle closest to the node direction
    let sourceHandle, targetHandle;
    if (Math.abs(angle + Math.PI / 2) < Math.PI / 4 || Math.abs(angle - 3 * Math.PI / 2) < Math.PI / 4) {
      sourceHandle = "top"; targetHandle = "bottom";
    } else if (Math.abs(angle - Math.PI / 2) < Math.PI / 4) {
      sourceHandle = "bottom"; targetHandle = "top";
    } else if (cx > 0) {
      sourceHandle = "right"; targetHandle = "left";
    } else {
      sourceHandle = "left"; targetHandle = "right";
    }

    nodes.push({
      id: nodeId,
      type: "provider",
      position: { x: cx - nodeW / 2, y: cy - nodeH / 2 },
      data,
      draggable: false,
    });

    edges.push({
      id: `e-${nodeId}`,
      type: "topology",
      source: "router",
      sourceHandle,
      target: nodeId,
      targetHandle,
      animated: false,
      data: { active, reduceMotion },
      style: edgeStyle(active, error),
    });
  });

  return { nodes, edges };
}

export default function ProviderTopology({ providers = [], activeProviders = [], errorProvider = "" }) {
  const reduceMotion = usePrefersReducedMotion();
  const { nodes: layoutNodes, edges } = useMemo(() => {
    const activeSet = new Set(activeProviders.map((id) => id.toLowerCase()));
    const errorSet = new Set(errorProvider ? [errorProvider.toLowerCase()] : []);
    return buildLayout(providers, activeSet, errorSet, reduceMotion);
  }, [providers, activeProviders, errorProvider, reduceMotion]);

  // Carry xyflow's own measurements across layout rebuilds. buildLayout returns
  // fresh node objects on every activity change; without `measured` on them,
  // xyflow discards each node's size and handle bounds, hides the node and
  // drops its edges until a ResizeObserver re-measure that can be missed
  // (see MeasurementGuard). Persisting the reported dimensions keeps nodes
  // measured, edges drawn and fitView aware of every node.
  const [measuredById, setMeasuredById] = useState({});
  const onNodesChange = useCallback((changes) => {
    const updates = {};
    let any = false;
    for (const c of changes) {
      if (c.type === "dimensions" && c.dimensions?.width > 0 && c.dimensions?.height > 0) {
        updates[c.id] = { width: c.dimensions.width, height: c.dimensions.height };
        any = true;
      }
    }
    if (!any) return;
    setMeasuredById((prev) => {
      const changed = Object.entries(updates).some(([id, d]) => prev[id]?.width !== d.width || prev[id]?.height !== d.height);
      return changed ? { ...prev, ...updates } : prev;
    });
  }, []);
  const nodes = useMemo(
    () => layoutNodes.map((n) => (measuredById[n.id] ? { ...n, measured: measuredById[n.id] } : n)),
    [layoutNodes, measuredById]
  );

  // Stable key — only remount when provider list changes
  const providersKey = useMemo(
    () => providers.map((p) => p.provider).sort().join(","),
    [providers]
  );

  const rfInstance = useRef(null);
  const containerRef = useRef(null);
  const onInit = useCallback((instance) => {
    rfInstance.current = instance;
    setTimeout(() => instance.fitView(FIT_OPTIONS), 50);
  }, []);

  // Re-fit on container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let timer;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (rfInstance.current) rfInstance.current.fitView(FIT_OPTIONS);
      }, 120);
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  // Re-fit when node count/layout changes
  useEffect(() => {
    if (rfInstance.current) {
      const id = setTimeout(() => rfInstance.current.fitView(FIT_OPTIONS), 50);
      return () => clearTimeout(id);
    }
  }, [nodes.length]);

  return (
    <div className="flex w-full min-w-0 flex-col gap-3 rounded-[22px] border border-border bg-surface/65 p-4 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-primary shadow-[0_0_8px_rgba(180,99,152,0.7)]" />
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-text-main">
            Live Routing Map
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] font-medium text-text-muted">
          <span className="inline-flex items-center gap-1.5 text-text-main/90"><span className="h-1.5 w-4 rounded-full bg-gradient-to-r from-[#a85a8e] via-[#cf8ab7] to-[#b69cf0]" />Active</span>
          <span className="inline-flex items-center gap-1.5 text-text-main/90"><span className="h-1.5 w-4 rounded-full bg-rose-500" />Error</span>
          <span className="inline-flex items-center gap-1.5 text-text-main/80"><span className="h-0.5 w-4 border-t-2 border-dashed border-[#c494b8]/80" />Idle</span>
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative h-[360px] w-full min-w-0 overflow-hidden rounded-[16px] border border-border-subtle sm:h-[440px]"
        style={{
          backgroundColor: "color-mix(in srgb, var(--color-bg) 72%, transparent)",
          backgroundImage: "radial-gradient(rgba(199, 127, 175, 0.16) 1px, transparent 1px)",
          backgroundSize: "22px 22px",
        }}
      >
        {providers.length === 0 ? (
          <div className="h-full flex items-center justify-center text-text-muted text-sm">
            No providers connected
          </div>
        ) : (
          <ReactFlow
            key={providersKey}
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={FIT_OPTIONS}
            minZoom={0.35}
            maxZoom={2}
            onInit={onInit}
            proOptions={{ hideAttribution: true }}
            panOnDrag
            zoomOnScroll
            zoomOnPinch
            zoomOnDoubleClick
            preventScrolling={false}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
          >
            <Controls position="bottom-left" showInteractive={false} className="react-flow-controls-custom" />
            <MeasurementGuard />
          </ReactFlow>
        )}
      </div>
    </div>
  );
}

ProviderTopology.propTypes = {
  providers: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string,
    provider: PropTypes.string,
    name: PropTypes.string,
  })),
  activeProviders: PropTypes.arrayOf(PropTypes.string),
  errorProvider: PropTypes.string,
};
