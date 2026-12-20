import { describe, expect, it, beforeEach } from 'vitest';
import { TOOL_BY_ID, TOOL_REGISTRY } from '@/registry/toolRegistry';
import { useAppStore } from '@/store/useAppStore';
import { ALL_PII_CATEGORIES } from '@/types/pdf';

describe('Vellum PDF Tool Registry & App Store', () => {
  beforeEach(() => {
    useAppStore.setState({
      documents: [],
      activeDocId: null,
      activeTool: 'select',
      zoom: 1.15,
      piiCategories: ALL_PII_CATEGORIES.map((c) => c.id),
      piiMatches: [],
      piiSelectedIds: [],
    });
  });

  it('registers all core Acrobat-class tools cleanly', () => {
    expect(TOOL_REGISTRY.length).toBeGreaterThanOrEqual(15);
    expect(TOOL_BY_ID['edit'].label).toContain('Edit');
    expect(TOOL_BY_ID['pen'].shortcut).toBe('P');
    expect(TOOL_BY_ID['redact-box'].group).toBe('redact');
    expect(TOOL_BY_ID['signature'].group).toBe('sign');
  });

  it('clamps zoom safely between 35% and 400%', () => {
    useAppStore.getState().setZoom(10.0);
    expect(useAppStore.getState().zoom).toBe(4.0);

    useAppStore.getState().setZoom(0.05);
    expect(useAppStore.getState().zoom).toBe(0.35);
  });

  it('toggles PII redaction categories cleanly', () => {
    const initialCount = useAppStore.getState().piiCategories.length;
    useAppStore.getState().togglePiiCategory('SIN');
    expect(useAppStore.getState().piiCategories).not.toContain('SIN');
    expect(useAppStore.getState().piiCategories.length).toBe(initialCount - 1);

    useAppStore.getState().togglePiiCategory('SIN');
    expect(useAppStore.getState().piiCategories).toContain('SIN');
  });

  it('switches tools and opens comments sidebar when note tool activated', () => {
    useAppStore.getState().setActiveTool('note');
    expect(useAppStore.getState().activeTool).toBe('note');
    expect(useAppStore.getState().rightSidebarOpen).toBe(true);
    expect(useAppStore.getState().rightTab).toBe('comments');
  });
});
