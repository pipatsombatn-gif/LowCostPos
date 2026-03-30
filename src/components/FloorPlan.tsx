import React, { useRef, useState, useCallback, useEffect, useLayoutEffect } from 'react';
import {
  Users,
  Move,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Trash2,
  SquareDashed,
  Square,
  LayoutGrid,
  List,
} from 'lucide-react';
import { cn } from '../lib/utils';
import type { FloorBlockKind } from '../api/client';

export interface FloorTable {
  id: string;
  name: string;
  status: 'available' | 'occupied' | 'reserved';
  capacity: number;
  zone: string;
  layoutX: number;
  layoutY: number;
  floor?: number;
}

/** แสดงบนผัง / รายการโต๊ะ — DB ยังใช้ indoor / terrace / vip */
export const ZONE_DISPLAY: Record<string, string> = {
  indoor: 'ห้องอาหาร',
  terrace: 'Terrace',
  vip: 'โถงคาเฟ่',
};

export type FloorZoneOverlay = {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

const NUDGE = 4;

const ZONE_STYLE_RING = [
  'border-amber-200/70 bg-amber-50/40',
  'border-stone-300/80 bg-stone-100/50',
  'border-emerald-200/65 bg-emerald-50/35',
  'border-sky-200/60 bg-sky-50/35',
  'border-violet-200/60 bg-violet-50/35',
];

function zoneStyleClass(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h + id.charCodeAt(i) * (i + 1)) % ZONE_STYLE_RING.length;
  return ZONE_STYLE_RING[h];
}

export type FloorBlockOverlay = {
  id: string;
  label: string;
  kind: FloorBlockKind;
  x: number;
  y: number;
  width: number;
  height: number;
};

function blockSolidClass(kind: FloorBlockKind): string {
  if (kind === 'walkway') return 'border border-slate-500/90 bg-slate-400/92';
  if (kind === 'other') return 'border border-stone-700/90 bg-stone-600/90';
  return 'border border-amber-950/80 bg-amber-900/88';
}

function clampRect(
  x: number,
  y: number,
  w: number,
  h: number
): { x: number; y: number; width: number; height: number } {
  const width = Math.min(100, Math.max(5, w));
  const height = Math.min(100, Math.max(5, h));
  const nx = Math.min(100 - width, Math.max(0, x));
  const ny = Math.min(100 - height, Math.max(0, y));
  return {
    x: Math.round(nx * 10) / 10,
    y: Math.round(ny * 10) / 10,
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
  };
}

export const FloorPlan: React.FC<{
  tables: FloorTable[];
  floorZones: FloorZoneOverlay[];
  floorBlocks: FloorBlockOverlay[];
  selectedId: string | null;
  onSelect: (t: FloorTable) => void;
  onClearTableSelection?: () => void;
  activeFloor: 2 | 3;
  onFloorChange: (f: 2 | 3) => void;
  editLayout: boolean;
  editTool: 'tables' | 'zones' | 'blocks';
  onEditToolChange: (tool: 'tables' | 'zones' | 'blocks') => void;
  /** ปุ่มข้างชั้น 2/3 — เปิดโหมดแก้ไข + สลับมุมมองผัง */
  onStartFloorLayout: (tool: 'tables' | 'zones' | 'blocks') => void;
  onEndFloorLayout: () => void;
  onTableLayoutCommit: (id: string, layoutX: number, layoutY: number) => void;
  onZoneCreate: (r: { x: number; y: number; width: number; height: number }) => Promise<void>;
  onZoneUpdate: (
    id: string,
    patch: Partial<{ label: string; x: number; y: number; width: number; height: number }>
  ) => Promise<void>;
  onZoneDelete: (id: string) => Promise<void>;
  onBlockCreate: (r: {
    x: number;
    y: number;
    width: number;
    height: number;
    kind: FloorBlockKind;
  }) => Promise<void>;
  onBlockUpdate: (
    id: string,
    patch: Partial<{
      label: string;
      kind: FloorBlockKind;
      x: number;
      y: number;
      width: number;
      height: number;
    }>
  ) => Promise<void>;
  onBlockDelete: (id: string) => Promise<void>;
  tableView: 'floor' | 'list';
  onTableViewChange: (v: 'floor' | 'list') => void;
}> = ({
  tables,
  floorZones,
  floorBlocks,
  selectedId,
  onSelect,
  onClearTableSelection,
  activeFloor,
  onFloorChange,
  editLayout,
  editTool,
  onEditToolChange,
  onStartFloorLayout,
  onEndFloorLayout,
  onTableLayoutCommit,
  onZoneCreate,
  onZoneUpdate,
  onZoneDelete,
  onBlockCreate,
  onBlockUpdate,
  onBlockDelete,
  tableView,
  onTableViewChange,
}) => {
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const previewRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const blockClickRef = useRef(false);

  const zoneMoveRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    ox: number;
    oy: number;
    ow: number;
    oh: number;
  } | null>(null);
  const zoneResizeRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    ox: number;
    oy: number;
    ow: number;
    oh: number;
  } | null>(null);
  const [zoneGeomPreview, setZoneGeomPreview] = useState<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const zoneGeomPreviewRef = useRef<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [zoneLabelDraft, setZoneLabelDraft] = useState('');
  const [addZoneMode, setAddZoneMode] = useState(false);
  const drawRef = useRef<{ x0: number; y0: number } | null>(null);
  const [drawPreview, setDrawPreview] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null
  );

  const blockMoveRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    ox: number;
    oy: number;
    ow: number;
    oh: number;
  } | null>(null);
  const blockResizeRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    ox: number;
    oy: number;
    ow: number;
    oh: number;
  } | null>(null);
  const [blockGeomPreview, setBlockGeomPreview] = useState<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const blockGeomPreviewRef = useRef<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [blockLabelDraft, setBlockLabelDraft] = useState('');
  const [addBlockMode, setAddBlockMode] = useState(false);
  const [drawBlockKind, setDrawBlockKind] = useState<FloorBlockKind>('counter');
  const blockDrawRef = useRef<{ x0: number; y0: number } | null>(null);
  const [blockDrawPreview, setBlockDrawPreview] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);

  useEffect(() => {
    setSelectedZoneId(null);
    setSelectedBlockId(null);
    setAddZoneMode(false);
    setAddBlockMode(false);
    setDrawPreview(null);
    setBlockDrawPreview(null);
    drawRef.current = null;
    blockDrawRef.current = null;
    onEditToolChange('tables');
  }, [activeFloor, onEditToolChange]);

  useEffect(() => {
    if (!editLayout) {
      setAddZoneMode(false);
      setAddBlockMode(false);
      setSelectedZoneId(null);
      setSelectedBlockId(null);
    }
  }, [editLayout]);

  /** ไม่รีเซ็ตช่องชื่อขณะพิมพ์เมื่อ polling อัปเดต floorZones */
  const labelDirtyRef = useRef(false);
  const prevSelectedZoneIdRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (prevSelectedZoneIdRef.current !== selectedZoneId) {
      prevSelectedZoneIdRef.current = selectedZoneId;
      labelDirtyRef.current = false;
    }
    if (!selectedZoneId) {
      setZoneLabelDraft('');
      return;
    }
    const z = floorZones.find((f) => f.id === selectedZoneId);
    if (!z) return;
    if (!labelDirtyRef.current) setZoneLabelDraft(z.label);
  }, [selectedZoneId, floorZones]);

  const blockLabelDirtyRef = useRef(false);
  const prevSelectedBlockIdRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (prevSelectedBlockIdRef.current !== selectedBlockId) {
      prevSelectedBlockIdRef.current = selectedBlockId;
      blockLabelDirtyRef.current = false;
    }
    if (!selectedBlockId) {
      setBlockLabelDraft('');
      return;
    }
    const b = floorBlocks.find((f) => f.id === selectedBlockId);
    if (!b) return;
    if (!blockLabelDirtyRef.current) setBlockLabelDraft(b.label);
  }, [selectedBlockId, floorBlocks]);

  const clientToPercent = useCallback((clientX: number, clientY: number): [number, number] => {
    const el = canvasRef.current;
    if (!el) return [50, 50];
    const r = el.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * 100;
    const y = ((clientY - r.top) / r.height) * 100;
    return [Math.min(100, Math.max(0, x)), Math.min(100, Math.max(0, y))];
  }, []);

  const displayZoneGeom = useCallback(
    (z: FloorZoneOverlay) => {
      if (zoneGeomPreview?.id === z.id) return zoneGeomPreview;
      return { x: z.x, y: z.y, width: z.width, height: z.height };
    },
    [zoneGeomPreview]
  );

  const displayBlockGeom = useCallback(
    (b: FloorBlockOverlay) => {
      if (blockGeomPreview?.id === b.id) return blockGeomPreview;
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    },
    [blockGeomPreview]
  );

  const onZonePointerMove = useCallback(
    (e: PointerEvent) => {
      const mv = zoneMoveRef.current;
      if (mv) {
        const [px, py] = clientToPercent(e.clientX, e.clientY);
        const [sx, sy] = clientToPercent(mv.startClientX, mv.startClientY);
        const nx = mv.ox + (px - sx);
        const ny = mv.oy + (py - sy);
        const c = clampRect(nx, ny, mv.ow, mv.oh);
        const geom = { id: mv.id, ...c };
        zoneGeomPreviewRef.current = geom;
        setZoneGeomPreview(geom);
        return;
      }
      const rz = zoneResizeRef.current;
      if (rz) {
        const [px, py] = clientToPercent(e.clientX, e.clientY);
        const [sx, sy] = clientToPercent(rz.startClientX, rz.startClientY);
        const nw = rz.ow + (px - sx);
        const nh = rz.oh + (py - sy);
        const c = clampRect(rz.ox, rz.oy, nw, nh);
        const geom = { id: rz.id, ...c };
        zoneGeomPreviewRef.current = geom;
        setZoneGeomPreview(geom);
      }
    },
    [clientToPercent]
  );

  const endZoneInteraction = useCallback(() => {
    const mv = zoneMoveRef.current;
    const rz = zoneResizeRef.current;
    zoneMoveRef.current = null;
    zoneResizeRef.current = null;
    window.removeEventListener('pointermove', onZonePointerMove);
    window.removeEventListener('pointerup', endZoneInteraction);
    window.removeEventListener('pointercancel', endZoneInteraction);

    const prev = zoneGeomPreviewRef.current;
    zoneGeomPreviewRef.current = null;
    setZoneGeomPreview(null);

    if (prev) {
      const { id, x, y, width, height } = prev;
      const orig = floorZones.find((f) => f.id === id);
      if (
        orig &&
        (orig.x !== x || orig.y !== y || orig.width !== width || orig.height !== height)
      ) {
        void onZoneUpdate(id, { x, y, width, height }).catch((e) =>
          alert(e instanceof Error ? e.message : 'บันทึกโซนไม่สำเร็จ')
        );
      }
    }
    if (mv || rz) {
      blockClickRef.current = true;
      window.setTimeout(() => {
        blockClickRef.current = false;
      }, 0);
    }
  }, [floorZones, onZoneUpdate, onZonePointerMove]);

  const onBlockPointerMove = useCallback(
    (e: PointerEvent) => {
      const mv = blockMoveRef.current;
      if (mv) {
        const [px, py] = clientToPercent(e.clientX, e.clientY);
        const [sx, sy] = clientToPercent(mv.startClientX, mv.startClientY);
        const nx = mv.ox + (px - sx);
        const ny = mv.oy + (py - sy);
        const c = clampRect(nx, ny, mv.ow, mv.oh);
        const geom = { id: mv.id, ...c };
        blockGeomPreviewRef.current = geom;
        setBlockGeomPreview(geom);
        return;
      }
      const rz = blockResizeRef.current;
      if (rz) {
        const [px, py] = clientToPercent(e.clientX, e.clientY);
        const [sx, sy] = clientToPercent(rz.startClientX, rz.startClientY);
        const nw = rz.ow + (px - sx);
        const nh = rz.oh + (py - sy);
        const c = clampRect(rz.ox, rz.oy, nw, nh);
        const geom = { id: rz.id, ...c };
        blockGeomPreviewRef.current = geom;
        setBlockGeomPreview(geom);
      }
    },
    [clientToPercent]
  );

  const endBlockInteraction = useCallback(() => {
    const mv = blockMoveRef.current;
    const rz = blockResizeRef.current;
    blockMoveRef.current = null;
    blockResizeRef.current = null;
    window.removeEventListener('pointermove', onBlockPointerMove);
    window.removeEventListener('pointerup', endBlockInteraction);
    window.removeEventListener('pointercancel', endBlockInteraction);

    const prev = blockGeomPreviewRef.current;
    blockGeomPreviewRef.current = null;
    setBlockGeomPreview(null);

    if (prev) {
      const { id, x, y, width, height } = prev;
      const orig = floorBlocks.find((f) => f.id === id);
      if (
        orig &&
        (orig.x !== x || orig.y !== y || orig.width !== width || orig.height !== height)
      ) {
        void onBlockUpdate(id, { x, y, width, height }).catch((e) =>
          alert(e instanceof Error ? e.message : 'บันทึกวัตถุไม่สำเร็จ')
        );
      }
    }
    if (mv || rz) {
      blockClickRef.current = true;
      window.setTimeout(() => {
        blockClickRef.current = false;
      }, 0);
    }
  }, [floorBlocks, onBlockUpdate, onBlockPointerMove]);

  const onBlockMoveDown = useCallback(
    (e: React.PointerEvent, b: FloorBlockOverlay) => {
      if (!editLayout || editTool !== 'blocks') return;
      e.preventDefault();
      e.stopPropagation();
      onClearTableSelection?.();
      setSelectedZoneId(null);
      setSelectedBlockId(b.id);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const g = displayBlockGeom(b);
      blockMoveRef.current = {
        id: b.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        ox: g.x,
        oy: g.y,
        ow: g.width,
        oh: g.height,
      };
      const startGeom = { id: b.id, ...g };
      blockGeomPreviewRef.current = startGeom;
      setBlockGeomPreview(startGeom);
      window.addEventListener('pointermove', onBlockPointerMove);
      window.addEventListener('pointerup', endBlockInteraction);
      window.addEventListener('pointercancel', endBlockInteraction);
    },
    [editLayout, editTool, onClearTableSelection, displayBlockGeom, onBlockPointerMove, endBlockInteraction]
  );

  const onBlockResizeDown = useCallback(
    (e: React.PointerEvent, b: FloorBlockOverlay) => {
      if (!editLayout || editTool !== 'blocks') return;
      e.preventDefault();
      e.stopPropagation();
      onClearTableSelection?.();
      setSelectedZoneId(null);
      setSelectedBlockId(b.id);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const g = displayBlockGeom(b);
      blockResizeRef.current = {
        id: b.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        ox: g.x,
        oy: g.y,
        ow: g.width,
        oh: g.height,
      };
      const startGeom = { id: b.id, ...g };
      blockGeomPreviewRef.current = startGeom;
      setBlockGeomPreview(startGeom);
      window.addEventListener('pointermove', onBlockPointerMove);
      window.addEventListener('pointerup', endBlockInteraction);
      window.addEventListener('pointercancel', endBlockInteraction);
    },
    [editLayout, editTool, onClearTableSelection, displayBlockGeom, onBlockPointerMove, endBlockInteraction]
  );

  const onZoneMoveDown = useCallback(
    (e: React.PointerEvent, z: FloorZoneOverlay) => {
      if (!editLayout || editTool !== 'zones') return;
      e.preventDefault();
      e.stopPropagation();
      onClearTableSelection?.();
      setSelectedBlockId(null);
      setSelectedZoneId(z.id);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const g = displayZoneGeom(z);
      zoneMoveRef.current = {
        id: z.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        ox: g.x,
        oy: g.y,
        ow: g.width,
        oh: g.height,
      };
      const startGeom = { id: z.id, ...g };
      zoneGeomPreviewRef.current = startGeom;
      setZoneGeomPreview(startGeom);
      window.addEventListener('pointermove', onZonePointerMove);
      window.addEventListener('pointerup', endZoneInteraction);
      window.addEventListener('pointercancel', endZoneInteraction);
    },
    [editLayout, editTool, onClearTableSelection, displayZoneGeom, onZonePointerMove, endZoneInteraction]
  );

  const onZoneResizeDown = useCallback(
    (e: React.PointerEvent, z: FloorZoneOverlay) => {
      if (!editLayout || editTool !== 'zones') return;
      e.preventDefault();
      e.stopPropagation();
      onClearTableSelection?.();
      setSelectedBlockId(null);
      setSelectedZoneId(z.id);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const g = displayZoneGeom(z);
      zoneResizeRef.current = {
        id: z.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        ox: g.x,
        oy: g.y,
        ow: g.width,
        oh: g.height,
      };
      const startGeom = { id: z.id, ...g };
      zoneGeomPreviewRef.current = startGeom;
      setZoneGeomPreview(startGeom);
      window.addEventListener('pointermove', onZonePointerMove);
      window.addEventListener('pointerup', endZoneInteraction);
      window.addEventListener('pointercancel', endZoneInteraction);
    },
    [editLayout, editTool, onClearTableSelection, displayZoneGeom, onZonePointerMove, endZoneInteraction]
  );

  useEffect(() => {
    return () => {
      window.removeEventListener('pointermove', onZonePointerMove);
      window.removeEventListener('pointerup', endZoneInteraction);
    };
  }, [onZonePointerMove, endZoneInteraction]);

  useEffect(() => {
    return () => {
      window.removeEventListener('pointermove', onBlockPointerMove);
      window.removeEventListener('pointerup', endBlockInteraction);
    };
  }, [onBlockPointerMove, endBlockInteraction]);

  const onDrawOverlayDown = useCallback(
    (e: React.PointerEvent) => {
      if (!addZoneMode || !editLayout || editTool !== 'zones') return;
      e.preventDefault();
      e.stopPropagation();
      const [x0, y0] = clientToPercent(e.clientX, e.clientY);
      drawRef.current = { x0, y0 };
      setDrawPreview({ x0, y0, x1: x0, y1: y0 });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

      const finishDraw = () => {
        drawRef.current = null;
        setDrawPreview(null);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', finishDraw);
      };

      const onMove = (ev: PointerEvent) => {
        const d0 = drawRef.current;
        if (!d0) return;
        const [x1, y1] = clientToPercent(ev.clientX, ev.clientY);
        setDrawPreview({ x0: d0.x0, y0: d0.y0, x1, y1 });
      };

      const onUp = async (ev: PointerEvent) => {
        const d0 = drawRef.current;
        if (!d0) {
          finishDraw();
          setAddZoneMode(false);
          return;
        }
        const [x1, y1] = clientToPercent(ev.clientX, ev.clientY);
        const left = Math.min(d0.x0, x1);
        const top = Math.min(d0.y0, y1);
        const right = Math.max(d0.x0, x1);
        const bottom = Math.max(d0.y0, y1);
        const w = right - left;
        const h = bottom - top;
        finishDraw();
        setAddZoneMode(false);
        if (w < 4 || h < 4) return;
        const rect = clampRect(left, top, w, h);
        try {
          await onZoneCreate(rect);
          setSelectedZoneId(null);
        } catch (err) {
          alert(err instanceof Error ? err.message : 'สร้างโซนไม่สำเร็จ');
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', finishDraw);
    },
    [addZoneMode, editLayout, editTool, clientToPercent, onZoneCreate]
  );

  const onBlockDrawOverlayDown = useCallback(
    (e: React.PointerEvent) => {
      if (!addBlockMode || !editLayout || editTool !== 'blocks') return;
      e.preventDefault();
      e.stopPropagation();
      const [x0, y0] = clientToPercent(e.clientX, e.clientY);
      blockDrawRef.current = { x0, y0 };
      setBlockDrawPreview({ x0, y0, x1: x0, y1: y0 });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

      const finishDraw = () => {
        blockDrawRef.current = null;
        setBlockDrawPreview(null);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', finishDraw);
      };

      const onMove = (ev: PointerEvent) => {
        const d0 = blockDrawRef.current;
        if (!d0) return;
        const [x1, y1] = clientToPercent(ev.clientX, ev.clientY);
        setBlockDrawPreview({ x0: d0.x0, y0: d0.y0, x1, y1 });
      };

      const onUp = async (ev: PointerEvent) => {
        const d0 = blockDrawRef.current;
        if (!d0) {
          finishDraw();
          setAddBlockMode(false);
          return;
        }
        const [x1, y1] = clientToPercent(ev.clientX, ev.clientY);
        const left = Math.min(d0.x0, x1);
        const top = Math.min(d0.y0, y1);
        const right = Math.max(d0.x0, x1);
        const bottom = Math.max(d0.y0, y1);
        const w = right - left;
        const h = bottom - top;
        finishDraw();
        if (w < 4 || h < 4) {
          setAddBlockMode(false);
          return;
        }
        const rect = clampRect(left, top, w, h);
        try {
          await onBlockCreate({ ...rect, kind: drawBlockKind });
          setSelectedBlockId(null);
          setAddBlockMode(false);
        } catch (err) {
          setAddBlockMode(true);
          alert(
            err instanceof Error
              ? `${err.message} (ถ้า 404: build image api ใหม่แล้ว up -d)`
              : 'สร้างวัตถุไม่สำเร็จ'
          );
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', finishDraw);
    },
    [addBlockMode, editLayout, editTool, clientToPercent, onBlockCreate, drawBlockKind]
  );

  const onPointerMove = useCallback(
    (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || !editLayout) return;
      const [px, py] = clientToPercent(e.clientX, e.clientY);
      const [sx, sy] = clientToPercent(d.startClientX, d.startClientY);
      const nx = d.origX + (px - sx);
      const ny = d.origY + (py - sy);
      const cx = Math.min(96, Math.max(4, nx));
      const cy = Math.min(94, Math.max(16, ny));
      const p = { id: d.id, x: cx, y: cy };
      previewRef.current = p;
      setDragPreview(p);
      if (Math.abs(e.clientX - d.startClientX) + Math.abs(e.clientY - d.startClientY) > 6) {
        movedRef.current = true;
      }
    },
    [clientToPercent, editLayout]
  );

  const endDrag = useCallback(() => {
    const d = dragRef.current;
    const prev = previewRef.current;
    const hadMove = movedRef.current;
    dragRef.current = null;
    previewRef.current = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    if (hadMove) {
      blockClickRef.current = true;
      window.setTimeout(() => {
        blockClickRef.current = false;
      }, 0);
    }
    if (d && prev && prev.id === d.id && hadMove) {
      onTableLayoutCommit(prev.id, Math.round(prev.x * 10) / 10, Math.round(prev.y * 10) / 10);
    }
    setDragPreview(null);
    movedRef.current = false;
  }, [onPointerMove, onTableLayoutCommit]);

  const onTablePointerDown = useCallback(
    (e: React.PointerEvent, table: FloorTable) => {
      if (!editLayout || editTool === 'zones' || editTool === 'blocks') return;
      e.preventDefault();
      e.stopPropagation();
      setSelectedZoneId(null);
      setSelectedBlockId(null);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      movedRef.current = false;
      const x = table.layoutX;
      const y = table.layoutY;
      dragRef.current = {
        id: table.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: x,
        origY: y,
      };
      const p = { id: table.id, x, y };
      previewRef.current = p;
      setDragPreview(p);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
    },
    [editLayout, editTool, onPointerMove, endDrag]
  );

  useEffect(() => {
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
    };
  }, [onPointerMove, endDrag]);

  const displayPos = (t: FloorTable) => {
    if (dragPreview?.id === t.id) return { x: dragPreview.x, y: dragPreview.y };
    return { x: t.layoutX, y: t.layoutY };
  };

  const nudgeSelected = (dx: number, dy: number) => {
    const t = tables.find((x) => x.id === selectedId);
    if (!t || !editLayout) return;
    const { x, y } = displayPos(t);
    const nx = Math.min(96, Math.max(4, x + dx));
    const ny = Math.min(94, Math.max(16, y + dy));
    onTableLayoutCommit(t.id, Math.round(nx * 10) / 10, Math.round(ny * 10) / 10);
  };

  const applyZoneLabel = useCallback(async () => {
    if (!selectedZoneId) return;
    const z = floorZones.find((f) => f.id === selectedZoneId);
    if (!z || z.label === zoneLabelDraft.trim()) return;
    try {
      await onZoneUpdate(selectedZoneId, { label: zoneLabelDraft.trim() });
      labelDirtyRef.current = false;
    } catch (e) {
      alert(e instanceof Error ? e.message : 'บันทึกชื่อโซนไม่สำเร็จ');
    }
  }, [selectedZoneId, floorZones, zoneLabelDraft, onZoneUpdate]);

  const applyBlockLabel = useCallback(async () => {
    if (!selectedBlockId) return;
    const b = floorBlocks.find((f) => f.id === selectedBlockId);
    if (!b || b.label === blockLabelDraft.trim()) return;
    try {
      await onBlockUpdate(selectedBlockId, { label: blockLabelDraft.trim() });
      blockLabelDirtyRef.current = false;
    } catch (e) {
      alert(e instanceof Error ? e.message : 'บันทึกชื่อวัตถุไม่สำเร็จ');
    }
  }, [selectedBlockId, floorBlocks, blockLabelDraft, onBlockUpdate]);

  const selectedZone = floorZones.find((z) => z.id === selectedZoneId) ?? null;
  const selectedBlock = floorBlocks.find((b) => b.id === selectedBlockId) ?? null;

  const zonesBtnActiveStyle =
    editLayout && editTool === 'zones'
      ? { backgroundColor: '#ea580c', color: '#ffffff', borderColor: '#c2410c' }
      : { backgroundColor: '#fed7aa', color: '#7c2d12', borderColor: '#fb923c' };

  const blocksBtnActiveStyle =
    editLayout && editTool === 'blocks'
      ? { backgroundColor: '#334155', color: '#ffffff', borderColor: '#1e293b' }
      : { backgroundColor: '#e2e8f0', color: '#1e293b', borderColor: '#94a3b8' };

  return (
    <div className="flex flex-col gap-4">
      {/* มุมมอง + จัดผัง/โซน อยู่บล็อกเดียว — ไม่ซ้ำกับแถบด้านบนแอป */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
        <span className="text-sm font-bold text-stone-900">มุมมอง</span>
        <button
          type="button"
          onClick={() => onTableViewChange('floor')}
          className={cn(
            'flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-all',
            tableView === 'floor' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
          )}
        >
          <LayoutGrid className="h-4 w-4 shrink-0" />
          ผังโต๊ะ
        </button>
        <button
          type="button"
          onClick={() => onTableViewChange('list')}
          className={cn(
            'flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-all',
            tableView === 'list' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
          )}
        >
          <List className="h-4 w-4 shrink-0" />
          รายการ
        </button>
      </div>

      {/* แถวชั้น — แยกจากปุ่มแก้ไข เพื่อไม่ให้ flex บีบปุ่มที่สองจนหาย */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-2xl border border-stone-200 bg-white p-1 shadow-sm">
          <button
            type="button"
            onClick={() => onFloorChange(2)}
            className={cn(
              'rounded-xl px-5 py-2.5 text-sm font-bold transition-all',
              activeFloor === 2 ? 'bg-stone-900 text-white shadow-md' : 'text-stone-500 hover:bg-stone-50'
            )}
          >
            ชั้น 2
          </button>
          <button
            type="button"
            onClick={() => onFloorChange(3)}
            className={cn(
              'rounded-xl px-5 py-2.5 text-sm font-bold transition-all',
              activeFloor === 3 ? 'bg-stone-900 text-white shadow-md' : 'text-stone-500 hover:bg-stone-50'
            )}
          >
            ชั้น 3
          </button>
        </div>
      </div>

      {/* แถวเต็มความกว้าง grid 2 ช่อง — ปุ่มจัดโซนอยู่คอลัมน์ขวาเสมอ (ไม่พึ่ง justify-between) */}
      <div
        role="group"
        aria-label="จัดผังโต๊ะ โซน และวัตถุทึบ"
        className={cn(
          'grid w-full max-w-full grid-cols-2 gap-3 sm:gap-3',
          editLayout ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
        )}
      >
        <button
          type="button"
          onClick={() => {
            if (editLayout) {
              onEditToolChange('tables');
              setSelectedZoneId(null);
              setSelectedBlockId(null);
              setAddZoneMode(false);
              setAddBlockMode(false);
              setDrawPreview(null);
              setBlockDrawPreview(null);
              drawRef.current = null;
              blockDrawRef.current = null;
            } else {
              onStartFloorLayout('tables');
            }
          }}
          className={cn(
            'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 px-3 py-3 text-sm font-bold transition-all',
            editLayout && editTool === 'tables'
              ? 'border-stone-900 bg-stone-900 text-white shadow-md'
              : 'border-stone-300 bg-white text-stone-800 hover:border-stone-500'
          )}
        >
          <Move className="h-4 w-4 shrink-0" aria-hidden />
          <span className="text-center leading-tight">จัดผังโต๊ะ</span>
        </button>

        <button
          id="btn-floor-zones-inline"
          type="button"
          aria-label="จัดโซนบนผังโต๊ะ"
          onClick={() => {
            if (editLayout) {
              setSelectedBlockId(null);
              setAddBlockMode(false);
              setBlockDrawPreview(null);
              blockDrawRef.current = null;
              onEditToolChange('zones');
            } else {
              onStartFloorLayout('zones');
            }
          }}
          className={cn(
            'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 px-3 py-3 text-base font-extrabold shadow-sm transition-all',
            !editLayout && 'hover:opacity-95'
          )}
          style={{
            display: 'flex',
            visibility: 'visible',
            opacity: 1,
            boxSizing: 'border-box',
            ...(!editLayout
              ? { backgroundColor: '#ea580c', color: '#ffffff', borderColor: '#9a3412' }
              : zonesBtnActiveStyle),
          }}
        >
          <SquareDashed className="h-5 w-5 shrink-0 text-inherit" aria-hidden />
          <span className="text-center leading-tight">จัดโซน</span>
        </button>

        <button
          type="button"
          aria-label="วัตถุทึบ เคาน์เตอร์ ทางเดิน"
          onClick={() => {
            if (editLayout) {
              setSelectedZoneId(null);
              setAddZoneMode(false);
              setDrawPreview(null);
              drawRef.current = null;
              onEditToolChange('blocks');
            } else {
              onStartFloorLayout('blocks');
            }
          }}
          className={cn(
            'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 px-3 py-3 text-base font-extrabold shadow-sm transition-all',
            !editLayout && 'hover:opacity-95'
          )}
          style={{
            display: 'flex',
            visibility: 'visible',
            opacity: 1,
            boxSizing: 'border-box',
            ...(!editLayout
              ? { backgroundColor: '#475569', color: '#ffffff', borderColor: '#334155' }
              : blocksBtnActiveStyle),
          }}
        >
          <Square className="h-5 w-5 shrink-0 text-inherit" aria-hidden />
          <span className="text-center leading-tight">วัตถุทึบ</span>
        </button>

        {editLayout && (
          <button
            type="button"
            onClick={onEndFloorLayout}
            className="flex min-h-12 w-full items-center justify-center rounded-2xl border-2 border-stone-400 bg-white px-3 py-3 text-sm font-bold text-stone-800 hover:border-red-400 hover:text-red-800"
          >
            จบการจัดผัง
          </button>
        )}
      </div>

      {editLayout && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2">
          สลับโหมดด้านล่าง: <span className="font-bold">ย้ายโต๊ะ</span> = ลากโต๊ะ ·{' '}
          <span className="font-bold">จัดโซน</span> = กรอบประเภทโซน ·{' '}
          <span className="font-bold">วัตถุทึบ</span> = สี่เหลี่ยมทึบ (บาร์ / ทางเดิน) ลากย้ายและวาดได้
        </p>
      )}

      {editLayout && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-bold uppercase tracking-wide text-stone-500">สลับโหมด</span>
          <div className="flex flex-wrap items-center gap-1 rounded-2xl border-2 border-stone-200 bg-white p-1 shadow-sm">
            <button
              type="button"
              onClick={() => {
                onEditToolChange('tables');
                setSelectedZoneId(null);
                setSelectedBlockId(null);
                setAddZoneMode(false);
                setAddBlockMode(false);
                setDrawPreview(null);
                setBlockDrawPreview(null);
                drawRef.current = null;
                blockDrawRef.current = null;
              }}
              className={cn(
                'rounded-xl px-5 py-2.5 text-sm font-bold transition-all',
                editTool === 'tables'
                  ? 'bg-stone-900 text-white shadow-md'
                  : 'text-stone-500 hover:bg-stone-50 hover:text-stone-800'
              )}
            >
              ย้ายโต๊ะ
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedBlockId(null);
                setAddBlockMode(false);
                setBlockDrawPreview(null);
                blockDrawRef.current = null;
                onEditToolChange('zones');
              }}
              className={cn(
                'rounded-xl px-5 py-2.5 text-sm font-bold transition-all',
                editTool === 'zones'
                  ? 'bg-orange-500 text-white shadow-md'
                  : 'text-stone-500 hover:bg-orange-50 hover:text-orange-900'
              )}
            >
              จัดโซน
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedZoneId(null);
                setAddZoneMode(false);
                setDrawPreview(null);
                drawRef.current = null;
                onEditToolChange('blocks');
              }}
              className={cn(
                'rounded-xl px-5 py-2.5 text-sm font-bold transition-all',
                editTool === 'blocks'
                  ? 'bg-slate-700 text-white shadow-md'
                  : 'text-stone-500 hover:bg-slate-100 hover:text-slate-900'
              )}
            >
              วัตถุทึบ
            </button>
          </div>
        </div>
      )}

      {editLayout && (
        <div className="flex flex-col gap-3 rounded-2xl border-2 border-stone-300 bg-white p-3 shadow-sm">
          <p className="text-xs font-bold text-stone-700">
            วาดบนผัง (โซน = เส้นประ · วัตถุทึบ = บาร์ / ทางเดิน) — กดปุ่มแล้วลากบนผังด้านล่าง
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (editTool === 'zones') {
                  setAddZoneMode((v) => !v);
                  setDrawPreview(null);
                  drawRef.current = null;
                } else {
                  onEditToolChange('zones');
                  setSelectedBlockId(null);
                  setAddBlockMode(false);
                  setBlockDrawPreview(null);
                  blockDrawRef.current = null;
                  setAddZoneMode(true);
                  setDrawPreview(null);
                  drawRef.current = null;
                }
              }}
              className={cn(
                'flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all',
                editTool === 'zones' && addZoneMode
                  ? 'bg-orange-500 text-white shadow-md'
                  : 'border border-orange-200 bg-orange-50 text-orange-950 hover:bg-orange-100'
              )}
            >
              <SquareDashed className="h-4 w-4 shrink-0" />
              {editTool === 'zones' && addZoneMode ? 'ยกเลิกวาดโซน' : 'วาดโซนใหม่'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (editTool === 'blocks') {
                  setAddBlockMode((v) => !v);
                  setBlockDrawPreview(null);
                  blockDrawRef.current = null;
                } else {
                  onEditToolChange('blocks');
                  setSelectedZoneId(null);
                  setAddZoneMode(false);
                  setDrawPreview(null);
                  drawRef.current = null;
                  setAddBlockMode(true);
                  setBlockDrawPreview(null);
                  blockDrawRef.current = null;
                }
              }}
              className={cn(
                'flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all',
                editTool === 'blocks' && addBlockMode
                  ? 'bg-slate-700 text-white shadow-md'
                  : 'border-2 border-slate-500 bg-slate-100 text-slate-900 hover:bg-slate-200'
              )}
            >
              <Square className="h-4 w-4 shrink-0" />
              {editTool === 'blocks' && addBlockMode ? 'ยกเลิกวาดวัตถุทึบ' : 'วาดวัตถุทึบ'}
            </button>
            {editTool === 'blocks' && (
              <div className="flex flex-wrap items-center gap-2 border-l border-stone-200 pl-3">
                <label className="text-xs font-bold text-stone-500">ชนิดที่วาด</label>
                <select
                  value={drawBlockKind}
                  onChange={(e) => setDrawBlockKind(e.target.value as FloorBlockKind)}
                  className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-sm"
                >
                  <option value="counter">เคาน์เตอร์ / บาร์</option>
                  <option value="walkway">ทางเดิน</option>
                  <option value="other">อื่น ๆ</option>
                </select>
              </div>
            )}
          </div>
          {addZoneMode && editTool === 'zones' && (
            <p className="text-xs font-semibold text-orange-800">ลากคลุมบนผังเพื่อสร้างโซน (กรอบเส้นประ)</p>
          )}
          {addBlockMode && editTool === 'blocks' && (
            <p className="text-xs font-semibold text-slate-800">ลากคลุมบนผังเพื่อสร้างสี่เหลี่ยมทึบ</p>
          )}
          {selectedZone && editTool === 'zones' && (
            <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
              <span className="text-xs font-bold text-stone-500">แก้โซนที่เลือก</span>
              <label className="text-xs font-bold text-stone-500">ชื่อโซน</label>
              <input
                type="text"
                value={zoneLabelDraft}
                onChange={(e) => {
                  labelDirtyRef.current = true;
                  setZoneLabelDraft(e.target.value);
                }}
                onBlur={() => void applyZoneLabel()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void applyZoneLabel();
                }}
                className="w-44 rounded-lg border border-stone-200 px-3 py-1.5 text-sm"
                maxLength={80}
              />
              <button
                type="button"
                onClick={() => void applyZoneLabel()}
                className="rounded-lg bg-stone-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-stone-700"
              >
                บันทึกชื่อ
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!confirm(`ลบโซน "${selectedZone.label}"?`)) return;
                  void onZoneDelete(selectedZone.id).catch((err) =>
                    alert(err instanceof Error ? err.message : 'ลบโซนไม่สำเร็จ')
                  );
                  setSelectedZoneId(null);
                }}
                className="flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-800 hover:bg-red-100"
              >
                <Trash2 className="h-4 w-4" />
                ลบโซน
              </button>
            </div>
          )}
          {selectedBlock && editTool === 'blocks' && (
            <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
              <span className="text-xs font-bold text-stone-500">แก้วัตถุที่เลือก</span>
              <label className="text-xs font-bold text-stone-500">ชื่อ</label>
              <input
                type="text"
                value={blockLabelDraft}
                onChange={(e) => {
                  blockLabelDirtyRef.current = true;
                  setBlockLabelDraft(e.target.value);
                }}
                onBlur={() => void applyBlockLabel()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void applyBlockLabel();
                }}
                className="w-40 rounded-lg border border-stone-200 px-3 py-1.5 text-sm"
                maxLength={80}
              />
              <button
                type="button"
                onClick={() => void applyBlockLabel()}
                className="rounded-lg bg-stone-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-stone-700"
              >
                บันทึกชื่อ
              </button>
              <label className="text-xs font-bold text-stone-500">ชนิด</label>
              <select
                value={selectedBlock.kind}
                onChange={(e) => {
                  const kind = e.target.value as FloorBlockKind;
                  void onBlockUpdate(selectedBlock.id, { kind }).catch((err) =>
                    alert(err instanceof Error ? err.message : 'อัปเดตชนิดไม่สำเร็จ')
                  );
                }}
                className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-sm"
              >
                <option value="counter">เคาน์เตอร์ / บาร์</option>
                <option value="walkway">ทางเดิน</option>
                <option value="other">อื่น ๆ</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!confirm(`ลบวัตถุ "${selectedBlock.label}"?`)) return;
                  void onBlockDelete(selectedBlock.id).catch((err) =>
                    alert(err instanceof Error ? err.message : 'ลบวัตถุไม่สำเร็จ')
                  );
                  setSelectedBlockId(null);
                }}
                className="flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-800 hover:bg-red-100"
              >
                <Trash2 className="h-4 w-4" />
                ลบวัตถุ
              </button>
            </div>
          )}
        </div>
      )}

      <div className="rounded-[32px] border border-stone-200 bg-gradient-to-br from-amber-50/80 via-white to-stone-100 p-6 shadow-inner">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-stone-900">
              ผังโต๊ะ Croco Hill · ชั้น {activeFloor}
            </h3>
            <p className="text-xs text-stone-500">สลับชั้น 2 / ชั้น 3 ด้านบน · โซนบันทึกแยกต่อชั้น</p>
            {editLayout && (
              <p className="mt-1 text-xs font-semibold text-slate-700">
                วาดวัตถุทึบ: ใช้ปุ่ม <span className="rounded bg-slate-200 px-1">วาดวัตถุทึบ</span> ในกล่องเครื่องมือด้านบน
                แล้วลากบนพื้นที่ผังด้านล่าง
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-3 text-[10px] font-bold uppercase tracking-wider text-stone-500">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> ว่าง
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-orange-500" /> มีลูกค้า
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> จอง
            </span>
          </div>
        </div>

        {editLayout &&
          editTool === 'tables' &&
          selectedId &&
          tables.some((t) => t.id === selectedId) && (
          <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
            <span className="text-xs font-bold text-stone-500 mr-2">ขยับโต๊ะที่เลือก:</span>
            <button
              type="button"
              onClick={() => nudgeSelected(-NUDGE, 0)}
              className="rounded-xl border border-stone-200 bg-white p-2 hover:bg-stone-50 shadow-sm"
              aria-label="ซ้าย"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => nudgeSelected(0, -NUDGE)}
                className="rounded-xl border border-stone-200 bg-white p-2 hover:bg-stone-50 shadow-sm"
                aria-label="บน"
              >
                <ChevronUp className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeSelected(0, NUDGE)}
                className="rounded-xl border border-stone-200 bg-white p-2 hover:bg-stone-50 shadow-sm"
                aria-label="ล่าง"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => nudgeSelected(NUDGE, 0)}
              className="rounded-xl border border-stone-200 bg-white p-2 hover:bg-stone-50 shadow-sm"
              aria-label="ขวา"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        )}

        <div
          ref={canvasRef}
          className={cn(
            'relative isolate mx-auto aspect-[16/10] max-h-[min(520px,55vh)] w-full overflow-hidden rounded-3xl border-2 border-dashed border-stone-300/80 bg-white/90 shadow-sm',
            !(addZoneMode && editTool === 'zones') && !(addBlockMode && editTool === 'blocks') && 'touch-none'
          )}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[14%] bg-gradient-to-r from-stone-800 via-stone-700 to-stone-800">
            <p className="flex h-full items-center justify-center px-2 text-center text-sm font-bold uppercase tracking-[0.12em] text-amber-100 sm:text-base md:text-lg">
              ครัว · บาร์ · เคาน์เตอร์ · ชั้น {activeFloor}
            </p>
          </div>

          {floorZones.map((z) => {
            const g = displayZoneGeom(z);
            const isSel = selectedZoneId === z.id;
            const zonesOnTop = editLayout && editTool === 'zones';
            return (
              <div
                key={z.id}
                className={cn(
                  'absolute rounded-2xl border-2 border-dashed transition-shadow',
                  zoneStyleClass(z.id),
                  !editLayout && 'pointer-events-none z-[1]',
                  editLayout &&
                    !zonesOnTop &&
                    'pointer-events-none z-[2] opacity-[0.92]',
                  zonesOnTop &&
                    (isSel
                      ? 'z-[26] cursor-grab active:cursor-grabbing'
                      : 'z-[24] cursor-grab active:cursor-grabbing'),
                  isSel && zonesOnTop && 'ring-2 ring-orange-500 ring-offset-1 shadow-md'
                )}
                style={{
                  left: `${g.x}%`,
                  top: `${g.y}%`,
                  width: `${g.width}%`,
                  height: `${g.height}%`,
                }}
                onPointerDown={(e) => onZoneMoveDown(e, z)}
                role="presentation"
              >
                <span
                  className={cn(
                    'pointer-events-none absolute -top-2 left-2 z-[1] max-w-[90%] truncate rounded-full px-2 py-0.5 text-[9px] font-bold shadow-sm',
                    'bg-white/95 text-stone-700'
                  )}
                >
                  {z.label}
                </span>
                {zonesOnTop && isSel && (
                  <button
                    type="button"
                    className="absolute bottom-0 right-0 z-10 h-4 w-4 translate-x-1/2 translate-y-1/2 cursor-se-resize rounded-sm border-2 border-orange-500 bg-white shadow-md"
                    aria-label="ปรับขนาด"
                    onPointerDown={(e) => onZoneResizeDown(e, z)}
                  />
                )}
              </div>
            );
          })}

          {floorBlocks.map((b) => {
            const g = displayBlockGeom(b);
            const isSel = selectedBlockId === b.id;
            const blocksOnTop = editLayout && editTool === 'blocks';
            return (
              <div
                key={b.id}
                className={cn(
                  'absolute rounded-xl shadow-sm transition-shadow',
                  blockSolidClass(b.kind),
                  !editLayout && 'pointer-events-none z-[5]',
                  editLayout && !blocksOnTop && 'pointer-events-none z-[5]',
                  blocksOnTop &&
                    (isSel
                      ? 'z-[26] cursor-grab active:cursor-grabbing'
                      : 'z-[24] cursor-grab active:cursor-grabbing'),
                  isSel && blocksOnTop && 'ring-2 ring-slate-900 ring-offset-1 shadow-md'
                )}
                style={{
                  left: `${g.x}%`,
                  top: `${g.y}%`,
                  width: `${g.width}%`,
                  height: `${g.height}%`,
                }}
                onPointerDown={(e) => onBlockMoveDown(e, b)}
                role="presentation"
              >
                <span
                  className={cn(
                    'pointer-events-none absolute left-1 top-1 z-[1] max-w-[calc(100%-8px)] truncate rounded px-1.5 py-0.5 text-[9px] font-bold shadow-sm',
                    'bg-black/25 text-white backdrop-blur-[2px]'
                  )}
                >
                  {b.label}
                </span>
                {blocksOnTop && isSel && (
                  <button
                    type="button"
                    className="absolute bottom-0 right-0 z-10 h-4 w-4 translate-x-1/2 translate-y-1/2 cursor-se-resize rounded-sm border-2 border-slate-900 bg-white shadow-md"
                    aria-label="ปรับขนาดวัตถุ"
                    onPointerDown={(e) => onBlockResizeDown(e, b)}
                  />
                )}
              </div>
            );
          })}

          {tables.map((table) => {
            const { x, y } = displayPos(table);
            const tablesActive = !editLayout || editTool === 'tables';
            return (
              <button
                key={table.id}
                type="button"
                onClick={() => {
                  if (blockClickRef.current) return;
                  setSelectedZoneId(null);
                  setSelectedBlockId(null);
                  onSelect(table);
                }}
                onPointerDown={(e) => onTablePointerDown(e, table)}
                style={{
                  left: `${x}%`,
                  top: `${y}%`,
                  transform: 'translate(-50%, -50%)',
                  zIndex: !tablesActive ? 6 : dragPreview?.id === table.id ? 20 : 10,
                }}
                className={cn(
                  'absolute flex min-w-[52px] flex-col items-center gap-0.5 rounded-2xl border-2 px-2 py-2 shadow-md transition-[box-shadow,ring]',
                  editLayout && tablesActive && 'cursor-grab active:cursor-grabbing',
                  editLayout && !tablesActive && 'pointer-events-none opacity-[0.88]',
                  table.status === 'available' && 'border-emerald-400 bg-emerald-50',
                  tablesActive && table.status === 'available' && 'hover:scale-105',
                  table.status === 'occupied' && 'border-orange-400 bg-orange-50',
                  table.status === 'reserved' && 'border-blue-400 bg-blue-50',
                  selectedId === table.id && 'ring-2 ring-stone-900 ring-offset-2',
                  editLayout && selectedId === table.id && 'ring-orange-500'
                )}
              >
                {editLayout && tablesActive && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-orange-500 text-[8px] text-white">
                    <Move className="h-2.5 w-2.5" />
                  </span>
                )}
                <span className="text-xs font-black leading-none">{table.name}</span>
                <span className="flex items-center gap-0.5 text-[9px] font-medium text-stone-500">
                  <Users className="h-3 w-3" />
                  {table.capacity}
                </span>
              </button>
            );
          })}

          {drawPreview && (
            <div
              className="pointer-events-none absolute z-[110] rounded-xl border-2 border-dashed border-orange-500 bg-orange-200/25"
              style={{
                left: `${Math.min(drawPreview.x0, drawPreview.x1)}%`,
                top: `${Math.min(drawPreview.y0, drawPreview.y1)}%`,
                width: `${Math.abs(drawPreview.x1 - drawPreview.x0)}%`,
                height: `${Math.abs(drawPreview.y1 - drawPreview.y0)}%`,
              }}
            />
          )}

          {blockDrawPreview && (
            <div
              className="pointer-events-none absolute z-[110] rounded-xl border-2 border-slate-700 bg-slate-400/35"
              style={{
                left: `${Math.min(blockDrawPreview.x0, blockDrawPreview.x1)}%`,
                top: `${Math.min(blockDrawPreview.y0, blockDrawPreview.y1)}%`,
                width: `${Math.abs(blockDrawPreview.x1 - blockDrawPreview.x0)}%`,
                height: `${Math.abs(blockDrawPreview.y1 - blockDrawPreview.y0)}%`,
              }}
            />
          )}

          {addZoneMode && editLayout && editTool === 'zones' && (
            <div
              className="pointer-events-auto absolute inset-0 z-[100] cursor-crosshair bg-orange-500/[0.08] ring-2 ring-inset ring-orange-400/50"
              onPointerDown={onDrawOverlayDown}
              aria-hidden
            />
          )}

          {addBlockMode && editLayout && editTool === 'blocks' && (
            <div
              className="pointer-events-auto absolute inset-0 z-[100] cursor-crosshair bg-slate-600/[0.14] ring-2 ring-inset ring-slate-500/60"
              onPointerDown={onBlockDrawOverlayDown}
              style={{ touchAction: 'none' }}
              aria-hidden
            />
          )}
        </div>
      </div>
    </div>
  );
};
