import React, { useState } from 'react';
import { engineClient } from '@/api/engineClient';
import { AnnotationLayer } from '@/components/viewer/AnnotationLayer';
import { InlineEditLayer } from '@/components/viewer/InlineEditLayer';
import { TextSelectionLayer } from '@/components/viewer/TextSelectionLayer';
import type { PageInfo, PageTextLayer } from '@/types/pdf';

interface Props {
  docId: string;
  page: PageInfo;
  version: number;
  zoom: number;
}

export const PageCanvas: React.FC<Props> = ({ docId, page, version, zoom }) => {
  const [textLayer, setTextLayer] = useState<PageTextLayer | null>(null);
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  const pixelW = Math.round(page.width * zoom);
  const pixelH = Math.round(page.height * zoom);
  const src = engineClient.getPageRenderUrl(docId, page.index, zoom, dpr, version);

  return (
    <div
      data-page-index={page.index}
      className="relative bg-white pdf-page-shadow rounded-[2px] shrink-0 overflow-visible"
      style={{ width: pixelW, height: pixelH }}
    >
      <img
        src={src}
        alt={`Page ${page.index + 1}`}
        draggable={false}
        className="w-full h-full block select-none pointer-events-none"
      />

      <TextSelectionLayer
        docId={docId}
        pageIndex={page.index}
        version={version}
        zoom={zoom}
        onTextLayerLoaded={setTextLayer}
      />

      <AnnotationLayer
        docId={docId}
        pageIndex={page.index}
        pageWidth={page.width}
        pageHeight={page.height}
        zoom={zoom}
        textLayer={textLayer}
      />

      <InlineEditLayer
        docId={docId}
        pageIndex={page.index}
        pageWidth={page.width}
        pageHeight={page.height}
        version={version}
        zoom={zoom}
      />
    </div>
  );
};
