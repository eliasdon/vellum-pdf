import type { ToolId } from '@/types/pdf';

export interface ToolDefinition {
  id: ToolId;
  label: string;
  shortLabel: string;
  group: 'browse' | 'edit' | 'annotate' | 'sign' | 'redact';
  shortcut?: string;
  description: string;
  cursor: string;
}

/**
 * Extensible tool registry — adding future tools or plugins only requires registering
 * a ToolDefinition and its canvas handler without rewriting toolbar wiring.
 */
export const TOOL_REGISTRY: ToolDefinition[] = [
  {
    id: 'select',
    label: 'Select Text',
    shortLabel: 'Select',
    group: 'browse',
    shortcut: 'V',
    description: 'Select and copy text from PDF pages',
    cursor: 'default',
  },
  {
    id: 'hand',
    label: 'Hand / Pan',
    shortLabel: 'Hand',
    group: 'browse',
    shortcut: 'H',
    description: 'Drag to scroll and pan across pages',
    cursor: 'grab',
  },
  {
    id: 'edit',
    label: 'Edit PDF',
    shortLabel: 'Edit',
    group: 'edit',
    shortcut: 'E',
    description: 'Click any existing text or image on the PDF to edit inline',
    cursor: 'default',
  },
  {
    id: 'add-text',
    label: 'Add Text',
    shortLabel: 'Text',
    group: 'edit',
    shortcut: 'T',
    description: 'Click anywhere on a page to write new styled text',
    cursor: 'text',
  },
  {
    id: 'pen',
    label: 'Freehand Pen',
    shortLabel: 'Pen',
    group: 'annotate',
    shortcut: 'P',
    description: 'Draw smooth freehand ink strokes on any page',
    cursor: 'crosshair',
  },
  {
    id: 'highlight',
    label: 'Highlight',
    shortLabel: 'Highlight',
    group: 'annotate',
    shortcut: 'M',
    description: 'Drag across text or areas to highlight',
    cursor: 'crosshair',
  },
  {
    id: 'underline',
    label: 'Underline',
    shortLabel: 'Underline',
    group: 'annotate',
    description: 'Underline passages cleanly',
    cursor: 'crosshair',
  },
  {
    id: 'strikeout',
    label: 'Strikethrough',
    shortLabel: 'Strike',
    group: 'annotate',
    description: 'Strike through text passages',
    cursor: 'crosshair',
  },
  {
    id: 'note',
    label: 'Sticky Comment',
    shortLabel: 'Comment',
    group: 'annotate',
    shortcut: 'C',
    description: 'Pin a sticky note comment anywhere on a page',
    cursor: 'copy',
  },
  {
    id: 'freetext',
    label: 'Text Callout',
    shortLabel: 'Callout',
    group: 'annotate',
    description: 'Place a bordered callout annotation box',
    cursor: 'crosshair',
  },
  {
    id: 'rectangle',
    label: 'Rectangle',
    shortLabel: 'Rect',
    group: 'annotate',
    description: 'Draw a rectangle shape annotation',
    cursor: 'crosshair',
  },
  {
    id: 'ellipse',
    label: 'Ellipse',
    shortLabel: 'Circle',
    group: 'annotate',
    description: 'Draw a circle or ellipse annotation',
    cursor: 'crosshair',
  },
  {
    id: 'arrow',
    label: 'Arrow',
    shortLabel: 'Arrow',
    group: 'annotate',
    description: 'Draw a directional arrow annotation',
    cursor: 'crosshair',
  },
  {
    id: 'line',
    label: 'Line',
    shortLabel: 'Line',
    group: 'annotate',
    description: 'Draw a straight line annotation',
    cursor: 'crosshair',
  },
  {
    id: 'stamp',
    label: 'Rubber Stamp',
    shortLabel: 'Stamp',
    group: 'annotate',
    description: 'Stamp Approved, Confidential, Draft, or custom labels',
    cursor: 'cell',
  },
  {
    id: 'signature',
    label: 'Place Signature',
    shortLabel: 'Sign',
    group: 'sign',
    shortcut: 'S',
    description: 'Sign PDF with drawn, typed, or uploaded signature',
    cursor: 'crosshair',
  },
  {
    id: 'redact-box',
    label: 'Manual Blackout Redact',
    shortLabel: 'Redact Box',
    group: 'redact',
    shortcut: 'R',
    description: 'Drag a black box to permanently erase text & image pixels underneath',
    cursor: 'crosshair',
  },
];

export const TOOL_BY_ID: Record<ToolId, ToolDefinition> = TOOL_REGISTRY.reduce(
  (acc, tool) => {
    acc[tool.id] = tool;
    return acc;
  },
  {} as Record<ToolId, ToolDefinition>,
);

export const AVAILABLE_FONTS = [
  'Helvetica',
  'Arial',
  'Calibri',
  'Segoe UI',
  'Times New Roman',
  'Georgia',
  'Courier New',
  'Verdana',
] as const;

export const PRESET_STAMPS = [
  { label: 'APPROVED', color: '#16a34a' },
  { label: 'CONFIDENTIAL', color: '#dc2626' },
  { label: 'DRAFT', color: '#2563eb' },
  { label: 'REVIEWED', color: '#7c3aed' },
  { label: 'SIGN HERE', color: '#ea580c' },
  { label: 'FINAL', color: '#0f172a' },
] as const;
