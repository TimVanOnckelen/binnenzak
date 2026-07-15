import React, { useState, useImperativeHandle, forwardRef } from 'react';
import {
  Box,
  VStack,
  HStack,
  Input,
  Button,
  Text,
} from '@chakra-ui/react';
import type { FamilyPlan, LifeAspect, Detail, PageSize, PageOrientation } from '../types';
import { WysiwygEditor } from './WysiwygEditor';
import './MindmapVisualization.css';

interface MindmapVisualizationProps {
  plan: FamilyPlan;
  onUpdate: (plan: FamilyPlan) => void;
  expandedAspect: string | null;
  onExpandedAspectChange: (aspectId: string | null) => void;
  editingDetailId: { aspectId: string; index: number; parentAspectId?: string } | null;
  onEditingDetailIdChange: (id: { aspectId: string; index: number; parentAspectId?: string } | null) => void;
  editingDetailValue: string;
  onEditingDetailValueChange: (value: string) => void;
  pageSize: PageSize;
  pageOrientation: PageOrientation;
}
interface SelectedElement {
  type: 'member' | 'aspect' | 'detail';
  id: string;
  parentId?: string;
}

const mixWithWhite = (hex: string, ratio: number): string => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * ratio);
  return `#${mix(r).toString(16).padStart(2, '0')}${mix(g).toString(16).padStart(2, '0')}${mix(b).toString(16).padStart(2, '0')}`;
};

// Soft pastel card fill derived from the aspect's stored (often saturated) color
const toPastel = (hex: string): string => mixWithWhite(hex, 0.62);

// Groups details into visual rows: a detail with startNewRow === false is
// laid out horizontally next to the previous one instead of starting a new
// (vertically stacked) row. The first detail always starts a row.
const groupDetailsIntoRows = (details: Detail[]): { detail: Detail; index: number }[][] => {
  const rows: { detail: Detail; index: number }[][] = [];
  details.forEach((detail, index) => {
    const startsNewRow = detail?.startNewRow !== false;
    if (startsNewRow || rows.length === 0) {
      rows.push([{ detail, index }]);
    } else {
      rows[rows.length - 1].push({ detail, index });
    }
  });
  return rows;
};

// Manual width override wins over the auto-calculated width; otherwise the
// card is at least as wide as its title and its (auto-estimated) content.
const getBubbleWidth = (aspect: LifeAspect, autoContentWidth: number, titleWidth: number): number =>
  aspect.width ?? Math.max(autoContentWidth, titleWidth);

const MIN_MANUAL_WIDTH = 120;

// Manual height override wins over the auto-calculated height.
const getBubbleHeight = (aspect: LifeAspect, autoHeight: number): number =>
  aspect.height ?? autoHeight;

const MIN_MANUAL_HEIGHT = 60;

const CARD_BORDER_COLOR = '#33334d';
const ARROW_COLOR = '#33334d';
const CENTER_LABEL_COLOR = '#7a1f3d';

// All A-series paper sizes share the same 1:√2 aspect ratio, so "A4 vs A3"
// only changes the print resolution, not the shape of the page guide.
const PAGE_RATIO = Math.SQRT2;

// Smallest rectangle with the given width/height ratio that fully contains
// a w x h box — used to size the page guide (and export canvas) around
// whatever the plan currently contains.
const fitToRatio = (w: number, h: number, ratio: number) => {
  const width = Math.max(w, h * ratio);
  const height = width / ratio;
  return { width, height };
};

const PAGE_SIZES_MM: Record<PageSize, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
};

const EXPORT_DPI = 300;
const mmToPx = (mm: number) => Math.round((mm / 25.4) * EXPORT_DPI);

// Real print pixel dimensions for the chosen paper size/orientation at 300dpi.
const getPagePixelSize = (pageSize: PageSize, orientation: PageOrientation) => {
  const mm = PAGE_SIZES_MM[pageSize];
  const portraitWidth = mmToPx(mm.width);
  const portraitHeight = mmToPx(mm.height);
  return orientation === 'landscape'
    ? { width: portraitHeight, height: portraitWidth }
    : { width: portraitWidth, height: portraitHeight };
};

export const MindmapVisualization = forwardRef<
  { exportToPNG: () => Promise<void>; exportToSVG: () => void; fitToView: () => void; fitToPage: () => void },
  MindmapVisualizationProps
>(({
  plan,
  onUpdate,
  expandedAspect,
  onExpandedAspectChange,
  editingDetailId,
  onEditingDetailIdChange,
  editingDetailValue,
  onEditingDetailValueChange,
  pageSize,
  pageOrientation,
}, ref) => {
  const [selected, setSelected] = useState<SelectedElement | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [newDetailValue, setNewDetailValue] = useState('');
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [draggedAspectId, setDraggedAspectId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [resizingAspectId, setResizingAspectId] = useState<string | null>(null);
  const [resizeStart, setResizeStart] = useState({ x: 0, width: 0 });
  const [resizingHeightAspectId, setResizingHeightAspectId] = useState<string | null>(null);
  const [heightResizeStart, setHeightResizeStart] = useState({ y: 0, height: 0 });
  const svgRef = React.useRef<SVGSVGElement>(null);

  const CENTER_X = 600;
  const CENTER_Y = 400;
  const CENTER_RADIUS = 70;
  // Clearance around the big center name label so arrows start just outside
  // it instead of converging under the text.
  const CENTER_LABEL_RADIUS = 50;
  const ASPECT_RADIUS = 350; // Increased from 280 to spread bubbles further apart

  const aspectCount = plan.aspects.length;
  const angleStep = (2 * Math.PI) / aspectCount;

  // Expose export and fit functions through ref
  useImperativeHandle(ref, () => ({
    exportToPNG,
    exportToSVG,
    fitToView: handleFitToView,
    fitToPage: handleFitToPage,
  }));

  const calculateBubbleDimensions = (details: Detail[]): { width: number; height: number } => {
    // Prefer width over height. Raised from 600 so rows with multiple
    // side-by-side details (columns) have room to breathe.
    const maxWidth = 900;
    const minWidth = 150;
    const minColumnWidth = 110; // comfortable floor per detail sharing a row

    const rows = groupDetailsIntoRows(details).map(row => row.map(r => r.detail));

    // Estimate longest single detail by stripping HTML (floor for single-column rows)
    let maxDetailLength = 0;
    details.forEach(detail => {
      // Handle both old string format and new Detail format
      const contentStr = typeof detail === 'string' ? detail : (detail?.content || '');
      const text = contentStr.replace(/<[^>]*>/g, '');
      maxDetailLength = Math.max(maxDetailLength, text.length);

      // Also check section content
      if (detail?.sections) {
        detail.sections.forEach(section => {
          const sectionText = section.content.replace(/<[^>]*>/g, '');
          maxDetailLength = Math.max(maxDetailLength, sectionText.length);
        });
      }
    });

    // Estimate the width each row actually needs: each detail sharing a row
    // keeps its own comfortable width instead of being squeezed evenly, so
    // a row with more/longer columns grows the card instead of cramping them.
    let widestRowWidth = 0;
    rows.forEach(row => {
      const rowWidth = row.reduce((sum, detail) => {
        const contentStr = typeof detail === 'string' ? detail : (detail?.content || '');
        const text = contentStr.replace(/<[^>]*>/g, '');
        return sum + Math.max(minColumnWidth, Math.ceil(text.length * 6.5) + 10);
      }, 0);
      widestRowWidth = Math.max(widestRowWidth, rowWidth);
    });

    // Calculate width based on longest detail and widest row, prefer wider but more reasonable
    const estimatedWidth = Math.min(
      maxWidth,
      Math.max(minWidth, Math.ceil(maxDetailLength * 6.5) + 30, widestRowWidth + 30)
    );
    const contentWidth = estimatedWidth - 30; // Account for padding

    // Calculate height based on actual content, grouping details into
    // horizontal rows (a detail with startNewRow === false joins the previous row)
    let totalHeight = 0;

    rows.forEach(row => {
      const rowWidth = contentWidth / row.length; // details in a row share the width
      const charPerLineInRow = rowWidth / 6.5; // More accurate character width estimate
      let rowHeight = 0;

      row.forEach(detail => {
        // Handle both old string format and new Detail format
        const contentStr = typeof detail === 'string' ? detail : (detail?.content || '');
        const text = contentStr.replace(/<[^>]*>/g, '').trim();
        const hasImage = /<img/.test(contentStr);
        const hasTable = /<table/.test(contentStr);

        if (!text && !hasImage && !hasTable && (!detail?.sections || detail.sections.length === 0)) return; // Skip completely empty details

        let detailHeight = 0;

        // Text height
        if (text) {
          const estimatedLines = Math.max(1, Math.ceil(text.length / charPerLineInRow));
          detailHeight += estimatedLines * 16; // 16px per line (reduced from 18)
        }

        // Image height - flexible based on width
        if (hasImage) {
          // Assume average aspect ratio of 4:3 (width:height)
          const estimatedImageHeight = rowWidth * 0.75; // 4:3 aspect ratio
          detailHeight += estimatedImageHeight + 6; // 6px margin around image
        }

        // Table height - flexible
        if (hasTable) {
          // Tables typically need 60-80px base + content
          detailHeight += 80;
        }

        // Sections height
        if (detail?.sections && detail.sections.length > 0) {
          // Each section takes space: title (20px) + content (variable) + padding (8px)
          detail.sections.forEach(section => {
            let sectionHeight = 20; // Title
            const sectionText = section.content.replace(/<[^>]*>/g, '').trim();
            const hasImageInSection = /<img/.test(section.content);

            if (sectionText) {
              const sectionLines = Math.max(1, Math.ceil(sectionText.length / (charPerLineInRow / detail.sections!.length)));
              sectionHeight += sectionLines * 14; // 14px per line for section content
            }

            if (hasImageInSection) {
              sectionHeight += (rowWidth / detail.sections!.length) * 0.75; // Scaled image height
            }

            detailHeight += sectionHeight + 8;
          });
        }

        rowHeight = Math.max(rowHeight, detailHeight); // row height = tallest detail in the row
      });

      totalHeight += rowHeight + 10; // 10px margin between rows
    });

    return {
      width: Math.round(estimatedWidth),
      height: Math.max(100, totalHeight + 40), // Reduced from 120, 50
    };
  };

  const getAspectPosition = (aspect: LifeAspect, index: number) => {
    if (aspect.x !== undefined && aspect.y !== undefined) {
      return { x: aspect.x, y: aspect.y };
    }
    const angle = index * angleStep - Math.PI / 2;
    const x = CENTER_X + ASPECT_RADIUS * Math.cos(angle);
    const y = CENTER_Y + ASPECT_RADIUS * Math.sin(angle);
    return { x, y };
  };

  const findAspectWithParent = (
    aspects: LifeAspect[],
    id: string
  ): { aspect: LifeAspect; parentId?: string } | undefined => {
    for (const aspect of aspects) {
      if (aspect.id === id) return { aspect };
      const subAspect = aspect.subAspects?.find((sa) => sa.id === id);
      if (subAspect) return { aspect: subAspect, parentId: aspect.id };
    }
    return undefined;
  };

  const handleAspectClick = (aspect: LifeAspect) => {
    onExpandedAspectChange(aspect.id);
    setSelected(null);
  };

  const handleMemberClick = () => {
    setSelected({ type: 'member', id: plan.familyMember.id });
    setEditingValue(plan.familyMember.name);
  };

  const handleDetailClick = (aspectId: string, detailIndex: number, detail: Detail, parentAspectId?: string) => {
    onEditingDetailIdChange({ aspectId, index: detailIndex, parentAspectId });
    onEditingDetailValueChange(detail.content);
  };

  const handleSave = () => {
    if (!selected) return;
    const updatedPlan = { ...plan };
    if (selected.type === 'member') {
      updatedPlan.familyMember.name = editingValue;
    } else if (selected.type === 'aspect') {
      const aspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === selected.id);
      if (aspect) aspect.title = editingValue;
    } else if (selected.type === 'detail' && selected.parentId !== undefined) {
      const aspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === selected.id);
      if (aspect) {
        const detail = aspect.details[parseInt(selected.parentId)];
        if (detail) detail.content = editingValue;
      }
    }
    updatedPlan.updatedAt = new Date();
    onUpdate(updatedPlan);
    setSelected(null);
  };

  const handleSaveDetailEdit = () => {
    if (!editingDetailId) return;
    const updatedPlan = { ...plan };
    
    let aspect: LifeAspect | undefined;
    if (editingDetailId.parentAspectId) {
      // This is a sub-aspect
      const parentAspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === editingDetailId.parentAspectId);
      if (parentAspect && parentAspect.subAspects) {
        aspect = parentAspect.subAspects.find((sa: LifeAspect) => sa.id === editingDetailId.aspectId);
      }
    } else {
      // This is a main aspect
      aspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === editingDetailId.aspectId);
    }
    
    if (aspect) {
      const detail = aspect.details[editingDetailId.index];
      if (detail) {
        detail.content = editingDetailValue;
        updatedPlan.updatedAt = new Date();
        onUpdate(updatedPlan);
      }
    }
    onEditingDetailIdChange(null);
    onEditingDetailValueChange('');
  };

  const handleAddDetail = (aspectId: string) => {
    if (!newDetailValue.trim()) return;
    const updatedPlan = { ...plan };
    const aspect = findAspectWithParent(updatedPlan.aspects, aspectId)?.aspect;
    if (aspect) {
      const newDetail: Detail = {
        id: Date.now().toString(),
        content: newDetailValue
      };
      aspect.details.push(newDetail);
      updatedPlan.updatedAt = new Date();
      onUpdate(updatedPlan);
      setNewDetailValue('');
    }
  };

  const handleRemoveDetail = (aspectId: string, detailIndex: number) => {
    const updatedPlan = { ...plan };
    const aspect = findAspectWithParent(updatedPlan.aspects, aspectId)?.aspect;
    if (!aspect) return;
    
    if (!window.confirm('Wil je dit detail verwijderen?')) {
      return;
    }
    
    if (aspect) {
      aspect.details.splice(detailIndex, 1);
      updatedPlan.updatedAt = new Date();
      onUpdate(updatedPlan);
    }
  };

  const handleMoveDetail = (aspectId: string, detailIndex: number, direction: 'up' | 'down') => {
    const updatedPlan = { ...plan };
    const aspect = findAspectWithParent(updatedPlan.aspects, aspectId)?.aspect;
    if (aspect) {
      const newIndex = direction === 'up' ? detailIndex - 1 : detailIndex + 1;
      if (newIndex >= 0 && newIndex < aspect.details.length) {
        [aspect.details[detailIndex], aspect.details[newIndex]] = [
          aspect.details[newIndex],
          aspect.details[detailIndex],
        ];
        updatedPlan.updatedAt = new Date();
        onUpdate(updatedPlan);
      }
    }
  };

  // Toggles whether a detail starts a new (vertical) row or joins the
  // previous detail's row (horizontal). Not meaningful for the first detail.
  const handleToggleDetailRow = (aspectId: string, detailIndex: number) => {
    if (detailIndex === 0) return;
    const updatedPlan = { ...plan };
    const aspect = findAspectWithParent(updatedPlan.aspects, aspectId)?.aspect;
    if (aspect) {
      const detail = aspect.details[detailIndex];
      if (detail) {
        detail.startNewRow = detail.startNewRow === false ? true : false;
        updatedPlan.updatedAt = new Date();
        onUpdate(updatedPlan);
      }
    }
  };

  // Converts a mouse position in screen pixels into the SVG's own viewBox
  // coordinate space, accounting for however the browser scaled the SVG to
  // fit its container (which is almost never a 1:1 pixel match to the
  // viewBox). Using this instead of raw clientX/clientY is what keeps
  // panning and dragging tracking the cursor 1:1 regardless of window size.
  const screenToViewBox = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: clientX, y: clientY };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: clientX, y: clientY };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const transformed = pt.matrixTransform(ctm.inverse());
    return { x: transformed.x, y: transformed.y };
  };

  // Converts a mouse position in screen pixels into "content space" - the
  // coordinate system aspect positions (pos.x/pos.y) are defined in, i.e.
  // the viewBox space with the current pan/zoom transform undone.
  const screenToContent = (clientX: number, clientY: number): { x: number; y: number } => {
    const viewBoxPoint = screenToViewBox(clientX, clientY);
    return {
      x: (viewBoxPoint.x - panX) / zoom,
      y: (viewBoxPoint.y - panY) / zoom,
    };
  };

  // Plain left-drag on empty canvas pans the view. Cards and resize handles
  // call stopPropagation() on their own onMouseDown, so this never fires
  // when the drag actually starts on one of them.
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 0) {
      setIsPanning(true);
      const viewBoxPoint = screenToViewBox(e.clientX, e.clientY);
      setPanStart({ x: viewBoxPoint.x - panX, y: viewBoxPoint.y - panY });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      const viewBoxPoint = screenToViewBox(e.clientX, e.clientY);
      setPanX(viewBoxPoint.x - panStart.x);
      setPanY(viewBoxPoint.y - panStart.y);
    }
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) {
      e.preventDefault();
      setZoom(Math.max(0.5, Math.min(3, zoom - e.deltaY * 0.001)));
    }
  };

  const handleResetView = () => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSave();
    else if (e.key === 'Escape') setSelected(null);
  };

  const calculateContentBounds = () => {
    // Calculate bounding box for all content
    const centerSeedRadius = Math.max(CENTER_RADIUS, CENTER_LABEL_RADIUS);
    let minX = CENTER_X - centerSeedRadius;
    let maxX = CENTER_X + centerSeedRadius;
    let minY = CENTER_Y - centerSeedRadius;
    let maxY = CENTER_Y + centerSeedRadius;

    // Check each aspect
    plan.aspects.forEach((aspect, index) => {
      const pos = getAspectPosition(aspect, index);
      const titleLength = aspect.title.length;
      const titleWidth = Math.min(150, Math.max(90, titleLength * 7.5 + 20));
      const titleHeight = titleLength > 12 ? 70 : 50;

      const detailDimensions = aspect.details.length > 0 ? calculateBubbleDimensions(aspect.details) : { width: 100, height: 0 };
      const bubbleWidth = getBubbleWidth(aspect, detailDimensions.width, titleWidth);
      const detailsHeight = detailDimensions.height;
      const totalHeight = getBubbleHeight(aspect, titleHeight + 10 + detailsHeight);
      
      const startY = pos.y - totalHeight / 2;
      const endY = pos.y + totalHeight / 2;
      const startX = pos.x - bubbleWidth / 2;
      const endX = pos.x + bubbleWidth / 2;

      minX = Math.min(minX, startX);
      maxX = Math.max(maxX, endX);
      minY = Math.min(minY, startY);
      maxY = Math.max(maxY, endY);

      // Also check sub-aspects
      if (aspect.subAspects && aspect.subAspects.length > 0) {
        const subAspectCount = aspect.subAspects.length;
        const subAngleStep = (2 * Math.PI) / subAspectCount;
        const subRadius = 220;

        aspect.subAspects.forEach((subAspect, subIndex) => {
          const angle = subIndex * subAngleStep - Math.PI / 2;
          const subPos = {
            x: pos.x + Math.cos(angle) * subRadius,
            y: pos.y + Math.sin(angle) * subRadius
          };

          const subTitleLength = subAspect.title.length;
          const subTitleWidth = Math.min(120, Math.max(70, subTitleLength * 7 + 15));
          const subTitleHeight = subTitleLength > 12 ? 60 : 45;

          const subDetailDimensions = subAspect.details.length > 0 ? calculateBubbleDimensions(subAspect.details) : { width: 80, height: 0 };
          const subBubbleWidth = getBubbleWidth(subAspect, subDetailDimensions.width, subTitleWidth);
          const subDetailsHeight = subDetailDimensions.height;
          const subTotalHeight = getBubbleHeight(subAspect, subTitleHeight + 8 + subDetailsHeight);

          const subStartY = subPos.y - subTotalHeight / 2;
          const subEndY = subPos.y + subTotalHeight / 2;
          const subStartX = subPos.x - subBubbleWidth / 2;
          const subEndX = subPos.x + subBubbleWidth / 2;

          minX = Math.min(minX, subStartX);
          maxX = Math.max(maxX, subEndX);
          minY = Math.min(minY, subStartY);
          maxY = Math.max(maxY, subEndY);
        });
      }
    });

    // Add padding to ensure all content is visible (increased for stroke width and margins)
    const padding = 60;
    return {
      x: Math.max(0, minX - padding),
      y: Math.max(0, minY - padding),
      width: maxX - minX + padding * 2,
      height: maxY - minY + padding * 2,
    };
  };

  // The page guide/export sheet: the smallest A4/A3-ratio rectangle that
  // contains all current content, centered over it with a small margin.
  // Both the on-screen dashed guide and the export functions derive from
  // this so what you see is what gets printed.
  const calculatePageBounds = () => {
    const content = calculateContentBounds();
    const ratio = pageOrientation === 'landscape' ? PAGE_RATIO : 1 / PAGE_RATIO;
    const page = fitToRatio(content.width, content.height, ratio);
    const contentCenterX = content.x + content.width / 2;
    const contentCenterY = content.y + content.height / 2;
    return {
      x: contentCenterX - page.width / 2,
      y: contentCenterY - page.height / 2,
      width: page.width,
      height: page.height,
      orientation: pageOrientation,
    };
  };

  // The <svg> uses preserveAspectRatio="xMidYMid meet" with a fixed
  // "0 0 1200 800" viewBox, so the whole viewBox is always visible
  // regardless of the container's actual pixel size — fitting math should
  // target these fixed viewBox dimensions, not getBoundingClientRect().
  const VIEWBOX_WIDTH = 1200;
  const VIEWBOX_HEIGHT = 800;

  // Centers and scales the view so `bounds` (in content space) fills the
  // viewBox. Shared by "fit to content" and "fit to page".
  const fitViewToBounds = (bounds: { x: number; y: number; width: number; height: number }) => {
    const zoomX = VIEWBOX_WIDTH / bounds.width;
    const zoomY = VIEWBOX_HEIGHT / bounds.height;
    const newZoom = Math.max(0.5, Math.min(3, Math.min(zoomX, zoomY) * 0.95));

    const newPanX = VIEWBOX_WIDTH / 2 - newZoom * (bounds.x + bounds.width / 2);
    const newPanY = VIEWBOX_HEIGHT / 2 - newZoom * (bounds.y + bounds.height / 2);

    setZoom(newZoom);
    setPanX(newPanX);
    setPanY(newPanY);
  };

  const handleFitToView = () => {
    fitViewToBounds(calculateContentBounds());
  };

  const handleFitToPage = () => {
    fitViewToBounds(calculatePageBounds());
  };

  // How to place the raw content bounds onto a real A4/A3 sheet: the page's
  // pixel size at print resolution, plus the scale/offset that centers the
  // content within it (contain-fit with a small margin) so the whole plan
  // always ends up on one page, whatever shape it happens to be.
  const computeExportPageLayout = (bounds: { x: number; y: number; width: number; height: number }) => {
    const page = getPagePixelSize(pageSize, pageOrientation);
    const margin = Math.round(Math.min(page.width, page.height) * 0.04);
    const availableWidth = page.width - margin * 2;
    const availableHeight = page.height - margin * 2;
    const scale = Math.min(availableWidth / bounds.width, availableHeight / bounds.height);
    const offsetX = (page.width - bounds.width * scale) / 2;
    const offsetY = (page.height - bounds.height * scale) / 2;
    return { page, scale, offsetX, offsetY };
  };

  const exportToSVG = async () => {
    return new Promise<void>((resolve) => {
      if (!svgRef.current) {
        resolve();
        return;
      }

      // Save current zoom/pan state
      const savedZoom = zoom;
      const savedPanX = panX;
      const savedPanY = panY;

      // Temporarily reset zoom and pan for clean export
      setZoom(1);
      setPanX(0);
      setPanY(0);

      // Use setTimeout to ensure the DOM updates before cloning
      setTimeout(() => {
        // Clone the SVG to avoid modifying the original
        const svgClone = svgRef.current?.cloneNode(true) as SVGSVGElement;
        if (!svgClone) {
          setZoom(savedZoom);
          setPanX(savedPanX);
          setPanY(savedPanY);
          resolve();
          return;
        }

        // Calculate bounds using the working calculateContentBounds function
        const bounds = calculateContentBounds();
        const { page, scale, offsetX, offsetY } = computeExportPageLayout(bounds);

        svgClone.setAttribute('viewBox', `0 0 ${page.width} ${page.height}`);
        svgClone.setAttribute('width', page.width.toString());
        svgClone.setAttribute('height', page.height.toString());

        // Scale and center content to fit the page
        const mainGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        mainGroup.setAttribute('transform', `translate(${offsetX - bounds.x * scale}, ${offsetY - bounds.y * scale}) scale(${scale})`);
        while (svgClone.firstChild) {
          mainGroup.appendChild(svgClone.firstChild);
        }
        svgClone.appendChild(mainGroup);

        // Add white background
        const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        bgRect.setAttribute('width', '100%');
        bgRect.setAttribute('height', '100%');
        bgRect.setAttribute('fill', 'white');
        svgClone.insertBefore(bgRect, svgClone.firstChild);

        // Add CSS styles to the SVG
        const styleElement = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      styleElement.textContent = `
        @import url('https://fonts.googleapis.com/css2?family=Roboto:wght@400;600;700&display=swap');
        svg { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
        .detail-content { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
        .detail-content strong { font-weight: bold; }
        .detail-content em { font-style: italic; }
        .detail-content s { text-decoration: line-through; }
        .detail-content table { border-collapse: collapse; font-size: 10px; }
        .detail-content table td,
        .detail-content table th { border: 1px solid #999; padding: 2px 4px; }
        .detail-content table th { background-color: #f0f0f0; font-weight: bold; }
        .detail-content img { max-width: 100%; height: auto; margin: 4px 0; border-radius: 2px; display: block; }
        .detail-content ul, .detail-content ol { padding-left: 12px; margin: 2px 0; }
        .detail-content li { margin-bottom: 1px; }
        .detail-content p { margin: 2px 0; }
      `;
      svgClone.insertBefore(styleElement, svgClone.firstChild);

      // Remove all add-detail buttons and the on-screen page guide
      const addDetailButtons = svgClone.querySelectorAll('.add-detail-button');
      addDetailButtons.forEach(btn => btn.remove());
      const pageGuides = svgClone.querySelectorAll('.page-guide');
      pageGuides.forEach(el => el.remove());

      // Serialize SVG to string
      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(svgClone);
      
      // Create download link
      const blob = new Blob([svgString], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${plan.familyMember.name}-gezinsplan.svg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      
      // Restore zoom/pan state
      setZoom(savedZoom);
      setPanX(savedPanX);
      setPanY(savedPanY);
      resolve();
        }, 50);
    });
  };

  const exportToPNG = async () => {
    return new Promise<void>((resolve) => {
      if (!svgRef.current) {
        resolve();
        return;
      }
      
      // Save current zoom/pan state
      const savedZoom = zoom;
      const savedPanX = panX;
      const savedPanY = panY;
      
      // Temporarily reset zoom and pan for clean export
      setZoom(1);
      setPanX(0);
      setPanY(0);
      
      // Use setTimeout to ensure the DOM updates before cloning
      setTimeout(() => {
        // Clone the SVG to avoid modifying the original
        const svgClone = svgRef.current?.cloneNode(true) as SVGSVGElement;
        if (!svgClone) {
          setZoom(savedZoom);
          setPanX(savedPanX);
          setPanY(savedPanY);
          resolve();
          return;
        }
      
        // Calculate bounds using the working calculateContentBounds function
        const bounds = calculateContentBounds();
        const { page, scale, offsetX, offsetY } = computeExportPageLayout(bounds);

        svgClone.setAttribute('viewBox', `0 0 ${page.width} ${page.height}`);
        svgClone.setAttribute('width', page.width.toString());
        svgClone.setAttribute('height', page.height.toString());

        // Scale and center content to fit the page
        const mainGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        mainGroup.setAttribute('transform', `translate(${offsetX - bounds.x * scale}, ${offsetY - bounds.y * scale}) scale(${scale})`);
        while (svgClone.firstChild) {
          mainGroup.appendChild(svgClone.firstChild);
        }
        svgClone.appendChild(mainGroup);

        // Add white background
        const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        bgRect.setAttribute('width', '100%');
        bgRect.setAttribute('height', '100%');
        bgRect.setAttribute('fill', 'white');
        svgClone.insertBefore(bgRect, svgClone.firstChild);

        // Add CSS styles to the SVG
        const styleElement = document.createElementNS('http://www.w3.org/2000/svg', 'style');
        styleElement.textContent = `
          @import url('https://fonts.googleapis.com/css2?family=Roboto:wght@400;600;700&display=swap');
          svg { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
          .detail-content { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
          .detail-content strong { font-weight: bold; }
          .detail-content em { font-style: italic; }
          .detail-content s { text-decoration: line-through; }
          .detail-content table { border-collapse: collapse; font-size: 10px; }
          .detail-content table td,
          .detail-content table th { border: 1px solid #999; padding: 2px 4px; }
          .detail-content table th { background-color: #f0f0f0; font-weight: bold; }
          .detail-content img { max-width: 100%; height: auto; margin: 4px 0; border-radius: 2px; display: block; }
          .detail-content ul, .detail-content ol { padding-left: 12px; margin: 2px 0; }
          .detail-content li { margin-bottom: 1px; }
          .detail-content p { margin: 2px 0; }
        `;
        svgClone.insertBefore(styleElement, svgClone.firstChild);

        // Remove all add-detail buttons and the on-screen page guide
        const addDetailButtons = svgClone.querySelectorAll('.add-detail-button');
        addDetailButtons.forEach(btn => btn.remove());
        const pageGuides = svgClone.querySelectorAll('.page-guide');
        pageGuides.forEach(el => el.remove());

        const serializer = new XMLSerializer();
        const svgString = serializer.serializeToString(svgClone);

        // Create canvas and draw SVG using base64 data URL
        const canvas = document.createElement('canvas');
        canvas.width = page.width;
        canvas.height = page.height;
        const ctx = canvas.getContext('2d');
        
        if (!ctx) {
          setZoom(savedZoom);
          setPanX(savedPanX);
          setPanY(savedPanY);
          resolve();
          return;
        }
        
        // Use base64 encoded data URL to avoid CORS taint
        const base64String = btoa(unescape(encodeURIComponent(svgString)));
        const dataUrl = `data:image/svg+xml;base64,${base64String}`;
        
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0);
        
        // Download PNG
        canvas.toBlob((blob) => {
          if (!blob) {
            setZoom(savedZoom);
            setPanX(savedPanX);
            setPanY(savedPanY);
            resolve();
            return;
          }
          const pngUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = pngUrl;
          link.download = `${plan.familyMember.name}-gezinsplan.png`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(pngUrl);
          
          // Restore zoom/pan state
          setZoom(savedZoom);
          setPanX(savedPanX);
          setPanY(savedPanY);
          resolve();
        });
      };
      img.onerror = () => {
        setZoom(savedZoom);
        setPanX(savedPanX);
        setPanY(savedPanY);
        resolve();
      };
      
      img.src = dataUrl;
        }, 50);
    });
  };

  // Point where a straight line from (fromX, fromY) enters the rectangle
  // centered at (cx, cy) — used so arrowheads land on the card's visible
  // border instead of a fixed corner that can end up hidden underneath it.
  const getCardEdgePoint = (fromX: number, fromY: number, cx: number, cy: number, halfWidth: number, halfHeight: number) => {
    const vx = fromX - cx;
    const vy = fromY - cy;
    if (vx === 0 && vy === 0) return { x: cx, y: cy };
    const scaleX = vx !== 0 ? halfWidth / Math.abs(vx) : Infinity;
    const scaleY = vy !== 0 ? halfHeight / Math.abs(vy) : Infinity;
    const scale = Math.min(scaleX, scaleY);
    return { x: cx + vx * scale, y: cy + vy * scale };
  };

  // Point on a circle of `radius` around (cx, cy), in the direction of
  // (towardX, towardY) — used so arrows start just outside the center
  // name label instead of converging underneath it.
  const getPointOnCircle = (cx: number, cy: number, towardX: number, towardY: number, radius: number) => {
    const dx = towardX - cx;
    const dy = towardY - cy;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    return { x: cx + (dx / dist) * radius, y: cy + (dy / dist) * radius };
  };

  const handleAspectMouseDown = (e: React.MouseEvent, aspectId: string, pos: { x: number; y: number }) => {
    if (e.button === 0 && !e.ctrlKey && !e.shiftKey) {
      e.stopPropagation();
      setDraggedAspectId(aspectId);
      const contentPoint = screenToContent(e.clientX, e.clientY);
      setDragOffset({
        x: contentPoint.x - pos.x,
        y: contentPoint.y - pos.y,
      });
    }
  };

  const handleAspectMouseMove = (e: React.MouseEvent) => {
    if (draggedAspectId) {
      const contentPoint = screenToContent(e.clientX, e.clientY);
      const newX = contentPoint.x - dragOffset.x;
      const newY = contentPoint.y - dragOffset.y;
      const updatedPlan = { ...plan };
      
      // First, try to find in main aspects
      let aspect = updatedPlan.aspects.find(a => a.id === draggedAspectId);
      
      // If not found in main aspects, search in sub-aspects
      if (!aspect) {
        for (const mainAspect of updatedPlan.aspects) {
          if (mainAspect.subAspects) {
            aspect = mainAspect.subAspects.find(sa => sa.id === draggedAspectId);
            if (aspect) break;
          }
        }
      }
      
      if (aspect) {
        aspect.x = newX;
        aspect.y = newY;
        onUpdate(updatedPlan);
      }
    }
  };

  const handleAspectMouseUp = () => {
    setDraggedAspectId(null);
  };

  // Manual width resize: dragging the handle on a card's right edge grows
  // the card symmetrically around its center, so the edge tracks the cursor.
  const handleResizeMouseDown = (e: React.MouseEvent, aspectId: string, currentWidth: number) => {
    e.stopPropagation();
    e.preventDefault();
    setResizingAspectId(aspectId);
    const contentPoint = screenToContent(e.clientX, e.clientY);
    setResizeStart({ x: contentPoint.x, width: currentWidth });
  };

  const handleResizeMouseMove = (e: React.MouseEvent) => {
    if (!resizingAspectId) return;
    const contentPoint = screenToContent(e.clientX, e.clientY);
    const deltaX = contentPoint.x - resizeStart.x;
    const newWidth = Math.max(MIN_MANUAL_WIDTH, Math.round(resizeStart.width + deltaX * 2));
    const updatedPlan = { ...plan };
    const found = findAspectWithParent(updatedPlan.aspects, resizingAspectId);
    if (found) {
      found.aspect.width = newWidth;
      onUpdate(updatedPlan);
    }
  };

  const handleResizeMouseUp = () => {
    setResizingAspectId(null);
  };

  // Double-clicking the handle clears the manual override so the card
  // goes back to auto-sizing from its content.
  const handleResizeDoubleClick = (e: React.MouseEvent, aspectId: string) => {
    e.stopPropagation();
    const updatedPlan = { ...plan };
    const found = findAspectWithParent(updatedPlan.aspects, aspectId);
    if (found) {
      delete found.aspect.width;
      updatedPlan.updatedAt = new Date();
      onUpdate(updatedPlan);
    }
  };

  // Same as the width handle, but along the card's bottom edge.
  const handleHeightResizeMouseDown = (e: React.MouseEvent, aspectId: string, currentHeight: number) => {
    e.stopPropagation();
    e.preventDefault();
    setResizingHeightAspectId(aspectId);
    const contentPoint = screenToContent(e.clientX, e.clientY);
    setHeightResizeStart({ y: contentPoint.y, height: currentHeight });
  };

  const handleHeightResizeMouseMove = (e: React.MouseEvent) => {
    if (!resizingHeightAspectId) return;
    const contentPoint = screenToContent(e.clientX, e.clientY);
    const deltaY = contentPoint.y - heightResizeStart.y;
    const newHeight = Math.max(MIN_MANUAL_HEIGHT, Math.round(heightResizeStart.height + deltaY * 2));
    const updatedPlan = { ...plan };
    const found = findAspectWithParent(updatedPlan.aspects, resizingHeightAspectId);
    if (found) {
      found.aspect.height = newHeight;
      onUpdate(updatedPlan);
    }
  };

  const handleHeightResizeMouseUp = () => {
    setResizingHeightAspectId(null);
  };

  const handleHeightResizeDoubleClick = (e: React.MouseEvent, aspectId: string) => {
    e.stopPropagation();
    const updatedPlan = { ...plan };
    const found = findAspectWithParent(updatedPlan.aspects, aspectId);
    if (found) {
      delete found.aspect.height;
      updatedPlan.updatedAt = new Date();
      onUpdate(updatedPlan);
    }
  };

  return (
    <HStack gap={0} align="stretch" w="100%" h="100%">
      <Box 
        flex={1} 
        h="100%" 
        overflow="hidden"
        position="relative"
        bg="#fafaf8"
        userSelect="none"
        onMouseDown={handleMouseDown}
        onMouseMove={(e) => {
          if (resizingAspectId) handleResizeMouseMove(e);
          else if (resizingHeightAspectId) handleHeightResizeMouseMove(e);
          else if (draggedAspectId) handleAspectMouseMove(e);
          else handleMouseMove(e);
        }}
        onMouseUp={() => {
          if (resizingAspectId) handleResizeMouseUp();
          else if (resizingHeightAspectId) handleHeightResizeMouseUp();
          else if (draggedAspectId) handleAspectMouseUp();
          else handleMouseUp();
        }}
        onMouseLeave={() => {
          if (resizingAspectId) handleResizeMouseUp();
          else if (resizingHeightAspectId) handleHeightResizeMouseUp();
          else if (draggedAspectId) handleAspectMouseUp();
          else handleMouseUp();
        }}
        onWheel={handleWheel}
        cursor={isPanning ? 'grabbing' : draggedAspectId ? 'grabbing' : resizingAspectId ? 'ew-resize' : resizingHeightAspectId ? 'ns-resize' : 'grab'}
      >
        {/* Zoom and Fit Controls */}
        <VStack
          position="absolute"
          bottom={4}
          right={4}
          gap={1}
          zIndex={1000}
          bg="white"
          p={2}
          borderRadius="md"
          shadow="md"
        >
          <Button
            size="sm"
            onClick={() => setZoom(Math.min(3, zoom + 0.2))}
            title="Zoom in"
          >
            +
          </Button>
          <Button
            size="sm"
            onClick={() => setZoom(Math.max(0.5, zoom - 0.2))}
            title="Zoom out"
          >
            −
          </Button>
          <Button
            size="sm"
            onClick={handleFitToView}
            title="Fit all items on screen"
          >
            ⊞
          </Button>
          <Button
            size="sm"
            onClick={handleFitToPage}
            title={`Toon hele ${pageSize}-pagina`}
          >
            📄
          </Button>
        </VStack>

        <svg
          ref={svgRef}
          className="mindmap-svg"
          style={{
            width: '100%',
            height: '100%'
          }}
          preserveAspectRatio="xMidYMid meet"
          viewBox="0 0 1200 800"
        >
          <g style={{ transform: `translate(${panX}px, ${panY}px) scale(${zoom})`, transformOrigin: '0 0', transition: isPanning ? 'none' : 'transform 0.1s ease-out' }}>
          <defs>
            <marker id="mindmap-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={ARROW_COLOR} />
            </marker>
            <marker id="mindmap-arrow-sm" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={ARROW_COLOR} />
            </marker>
          </defs>

          {/* Page boundary guide - shows what will fit on one printed page */}
          {(() => {
            const pageBounds = calculatePageBounds();
            return (
              <g className="page-guide" style={{ pointerEvents: 'none' }}>
                <rect
                  x={pageBounds.x}
                  y={pageBounds.y}
                  width={pageBounds.width}
                  height={pageBounds.height}
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="2"
                  strokeDasharray="10 6"
                  rx="4"
                  ry="4"
                />
                <text
                  x={pageBounds.x + pageBounds.width - 10}
                  y={pageBounds.y - 12}
                  textAnchor="end"
                  fontSize="14"
                  fontWeight="bold"
                  fill="#94a3b8"
                  style={{ textTransform: 'uppercase', letterSpacing: '0.5px' }}
                >
                  {pageSize} · {pageBounds.orientation === 'landscape' ? 'liggend' : 'staand'}
                </text>
              </g>
            );
          })()}

          {plan.aspects.map(() => {
            return null;
          })}

          {/* Draw all lines first (behind everything) */}
          {plan.aspects.map((aspect: LifeAspect, index: number) => {
            const pos = getAspectPosition(aspect, index);
            const titleLength = aspect.title.length;
            const titleWidth = Math.min(150, Math.max(90, titleLength * 7.5 + 20));
            const titleHeight = titleLength > 12 ? 70 : 50;
            const detailDimensions = aspect.details.length > 0 ? calculateBubbleDimensions(aspect.details) : { width: 100, height: 0 };
            const bubbleWidth = getBubbleWidth(aspect, detailDimensions.width, titleWidth);
            const totalHeight = getBubbleHeight(aspect, titleHeight + 10 + detailDimensions.height);
            const edgePoint = getCardEdgePoint(CENTER_X, CENTER_Y, pos.x, pos.y, bubbleWidth / 2, totalHeight / 2);
            const startPoint = getPointOnCircle(CENTER_X, CENTER_Y, pos.x, pos.y, CENTER_LABEL_RADIUS);

            return (
              <line
                key={`line-${aspect.id}`}
                x1={startPoint.x}
                y1={startPoint.y}
                x2={edgePoint.x}
                y2={edgePoint.y}
                stroke={ARROW_COLOR}
                strokeWidth="3.5"
                strokeLinecap="round"
                markerEnd="url(#mindmap-arrow)"
              />
            );
          })}

          {/* Draw sub-aspect connecting lines (before bubbles so they appear behind) */}
          {plan.aspects.map((aspect: LifeAspect, index: number) => {
            if (!aspect.subAspects || aspect.subAspects.length === 0) return null;
            
            const parentPos = getAspectPosition(aspect, index);
            const subAspectCount = aspect.subAspects.length;
            const subAngleStep = (2 * Math.PI) / subAspectCount;
            const subRadius = 220;
            
            return aspect.subAspects.map((subAspect: LifeAspect, subIndex: number) => {
              const angle = subIndex * subAngleStep - Math.PI / 2;
              const subPos = {
                x: parentPos.x + Math.cos(angle) * subRadius,
                y: parentPos.y + Math.sin(angle) * subRadius
              };
              const subTitleLength = subAspect.title.length;
              const subTitleWidth = Math.min(120, Math.max(70, subTitleLength * 7 + 15));
              const subTitleHeight = subTitleLength > 12 ? 60 : 45;
              const subDetailDimensions = subAspect.details.length > 0 ? calculateBubbleDimensions(subAspect.details) : { width: 80, height: 0 };
              const subBubbleWidth = getBubbleWidth(subAspect, subDetailDimensions.width, subTitleWidth);
              const subTotalHeight = getBubbleHeight(subAspect, subTitleHeight + 8 + subDetailDimensions.height);
              const edgePoint = getCardEdgePoint(parentPos.x, parentPos.y, subPos.x, subPos.y, subBubbleWidth / 2, subTotalHeight / 2);

              return (
                <line
                  key={`sub-line-${subAspect.id}`}
                  x1={parentPos.x}
                  y1={parentPos.y}
                  x2={edgePoint.x}
                  y2={edgePoint.y}
                  stroke={ARROW_COLOR}
                  strokeWidth="2.5"
                  opacity="0.75"
                  markerEnd="url(#mindmap-arrow-sm)"
                  style={{ pointerEvents: 'none' }}
                />
              );
            });
          })}

          {/* Draw all bubbles and details */}
          {plan.aspects.map((aspect: LifeAspect, index: number) => {
            const pos = getAspectPosition(aspect, index);
            const cardFill = toPastel(aspect.color);

            // Calculate title bubble size based on text length
            const titleLength = aspect.title.length;
            const titleWidth = Math.min(150, Math.max(90, titleLength * 7.5 + 20));
            const titleHeight = titleLength > 12 ? 70 : 50;

            const detailPadding = 15;
            const detailDimensions = aspect.details.length > 0 ? calculateBubbleDimensions(aspect.details) : { width: 100, height: 0 };
            const bubbleWidth = getBubbleWidth(aspect, detailDimensions.width, titleWidth);
            const detailsHeight = detailDimensions.height;
            const totalHeight = getBubbleHeight(aspect, titleHeight + 10 + detailsHeight);
            const startY = pos.y - totalHeight / 2;
            const titleY = startY + (titleLength > 15 ? titleHeight / 2 + 4 : titleHeight / 2);
            const detailsY = startY + titleHeight - 10;
            // Derived from card geometry (not detailsHeight directly) so a
            // manual height override actually grows/shrinks the content area.
            const detailsBoxHeight = (startY + totalHeight) - detailsY;

            return (
              <g key={`aspect-${aspect.id}`}>
                {/* Unified card - single pastel rounded rectangle for title + details */}
                <rect
                  x={pos.x - bubbleWidth / 2}
                  y={startY}
                  width={bubbleWidth}
                  height={totalHeight}
                  rx="16"
                  ry="16"
                  fill={cardFill}
                  stroke={CARD_BORDER_COLOR}
                  strokeWidth="2"
                  onClick={() => handleAspectClick(aspect)}
                  onMouseDown={(e) => handleAspectMouseDown(e as any, aspect.id, pos)}
                  style={{ cursor: draggedAspectId === aspect.id ? 'grabbing' : 'grab', opacity: draggedAspectId === aspect.id ? 0.6 : 1 }}
                />
                {/* Manual resize handle - drag to grow/shrink card width, double-click to auto-fit */}
                <g
                  onMouseDown={(e) => handleResizeMouseDown(e as any, aspect.id, bubbleWidth)}
                  onDoubleClick={(e) => handleResizeDoubleClick(e as any, aspect.id)}
                  style={{ cursor: 'ew-resize' }}
                >
                  <rect
                    x={pos.x + bubbleWidth / 2 - 5}
                    y={startY}
                    width={10}
                    height={totalHeight}
                    fill="transparent"
                  />
                  <rect
                    x={pos.x + bubbleWidth / 2 - 2}
                    y={pos.y - 8}
                    width={4}
                    height={16}
                    rx="2"
                    fill={CARD_BORDER_COLOR}
                    opacity={resizingAspectId === aspect.id ? 0.9 : 0.35}
                  />
                </g>
                {/* Manual resize handle - drag to grow/shrink card height, double-click to auto-fit */}
                <g
                  onMouseDown={(e) => handleHeightResizeMouseDown(e as any, aspect.id, totalHeight)}
                  onDoubleClick={(e) => handleHeightResizeDoubleClick(e as any, aspect.id)}
                  style={{ cursor: 'ns-resize' }}
                >
                  <rect
                    x={pos.x - bubbleWidth / 2}
                    y={startY + totalHeight - 5}
                    width={bubbleWidth}
                    height={10}
                    fill="transparent"
                  />
                  <rect
                    x={pos.x - 8}
                    y={startY + totalHeight - 2}
                    width={16}
                    height={4}
                    rx="2"
                    fill={CARD_BORDER_COLOR}
                    opacity={resizingHeightAspectId === aspect.id ? 0.9 : 0.35}
                  />
                </g>
                {aspect.details.length > 0 && (
                  <line
                    x1={pos.x - bubbleWidth / 2 + 12}
                    x2={pos.x + bubbleWidth / 2 - 12}
                    y1={startY + titleHeight}
                    y2={startY + titleHeight}
                    stroke={CARD_BORDER_COLOR}
                    strokeWidth="1"
                    opacity="0.3"
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                <text
                  x={pos.x}
                  y={titleY}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize="13"
                  fontWeight="bold"
                  fill={CARD_BORDER_COLOR}
                  onClick={() => handleAspectClick(aspect)}
                  style={{ cursor: 'pointer', pointerEvents: 'none', wordWrap: 'break-word', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                  {aspect.title.length > 15 ? (
                    <>
                      <tspan x={pos.x} dy="0">{aspect.title.substring(0, Math.ceil(aspect.title.length / 2))}</tspan>
                      <tspan x={pos.x} dy="14">{aspect.title.substring(Math.ceil(aspect.title.length / 2))}</tspan>
                    </>
                  ) : (
                    aspect.title
                  )}
                </text>

                {/* Details content */}
                {aspect.details.length > 0 && (
                  <g>
                    {/* Use foreignObject to render HTML content */}
                    <foreignObject
                      x={pos.x - bubbleWidth / 2 + detailPadding}
                      y={detailsY + detailPadding}
                      width={bubbleWidth - detailPadding * 2}
                      height={detailsBoxHeight - detailPadding * 2}
                      onClick={() => handleAspectClick(aspect)}
                      style={{ pointerEvents: 'none', overflow: 'hidden' }}
                    >
                      <div style={{ fontSize: '11px', color: '#333', lineHeight: '1.4', padding: '0 2px', overflow: 'hidden', width: '100%', height: '100%' }}>
                        {groupDetailsIntoRows(aspect.details).map((row, rowIndex) => (
                          <div className="detail-row" key={`detail-row-${rowIndex}`}>
                            {row.map(({ detail, index: detailIndex }) => (
                              <div
                                className="bubble-detail"
                                key={`detail-preview-${detailIndex}`}
                                style={{
                                  cursor: 'pointer',
                                  wordBreak: 'break-word',
                                  whiteSpace: 'normal',
                                  borderBottom: '1px solid #e0e0e0',
                                  paddingBottom: '4px',
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDetailClick(aspect.id, detailIndex, detail);
                                }}
                              >
                                {/* Detail content */}
                                <div className="bubble-content" style={{ marginBottom: detail.sections && detail.sections.length > 0 ? '4px' : '0' }}
                                  dangerouslySetInnerHTML={{
                                    __html: detail.content,
                                  }} />

                                {/* Sections as columns if they exist */}
                                {detail.sections && detail.sections.length > 0 && (
                                  <div style={{
                                    display: 'flex',
                                    gap: '8px',
                                    marginTop: '4px',
                                    overflow: 'hidden',
                                  }}>
                                    {detail.sections.map((section) => (
                                      <div
                                        key={section.id}
                                        style={{
                                          flex: '1',
                                          minWidth: '0',
                                          overflow: 'hidden',
                                        }}
                                      >
                                        <div style={{
                                          fontWeight: 'bold',
                                          color: '#333',
                                          marginBottom: '2px',
                                          whiteSpace: 'nowrap',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          fontSize: '9px',
                                        }}>
                                          {section.title}
                                        </div>
                                        <div style={{
                                          color: '#666',
                                          fontSize: '8px',
                                          whiteSpace: 'normal',
                                          wordBreak: 'break-word',
                                          overflow: 'hidden',
                                        }} className="section-content">
                                          <div style={{ fontSize: '8px' }} dangerouslySetInnerHTML={{ __html: section.content }} />
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    </foreignObject>
                    {/* Add new detail button - Top right icon */}
                    <g 
                      className="add-detail-button"
                      onClick={() => {
                        const updatedPlan = { ...plan };
                        const asp = updatedPlan.aspects.find(a => a.id === aspect.id);
                        if (asp) {
                          const newDetail: Detail = {
                            id: Date.now().toString(),
                            content: 'New detail'
                          };
                          asp.details.push(newDetail);
                          updatedPlan.updatedAt = new Date();
                          onUpdate(updatedPlan);
                        }
                      }} 
                      style={{ cursor: 'pointer' }}
                    >
                      <circle
                        cx={pos.x + bubbleWidth / 2 - 12}
                        cy={detailsY - 8}
                        r="10"
                        fill="#4299e1"
                        stroke="#2c5282"
                        strokeWidth="1"
                      />
                      <text
                        x={pos.x + bubbleWidth / 2 - 12}
                        y={detailsY - 8}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize="14"
                        fontWeight="bold"
                        fill="white"
                        style={{ pointerEvents: 'none' }}
                      >
                        +
                      </text>
                    </g>
                  </g>
                )}
              </g>
            );
          })}

          {/* Draw sub-aspects for each aspect */}
          {plan.aspects.map((aspect: LifeAspect, index: number) => {
            if (!aspect.subAspects || aspect.subAspects.length === 0) return null;
            
            const parentPos = getAspectPosition(aspect, index);
            const subAspectCount = aspect.subAspects.length;
            const subAngleStep = (2 * Math.PI) / subAspectCount;
            const subRadius = 220; // Distance from parent aspect - increased to avoid overlap
            
            return aspect.subAspects.map((subAspect: LifeAspect, subIndex: number) => {
              const angle = subIndex * subAngleStep - Math.PI / 2; // Start from top
              const subPos = {
                x: parentPos.x + Math.cos(angle) * subRadius,
                y: parentPos.y + Math.sin(angle) * subRadius
              };
              
              const titleLength = subAspect.title.length;
              const titleWidth = Math.min(120, Math.max(70, titleLength * 7 + 15));
              const titleHeight = titleLength > 12 ? 60 : 45;

              // Calculate sub-aspect detail bubble dimensions
              const subDetailDimensions = subAspect.details.length > 0 ? calculateBubbleDimensions(subAspect.details) : { width: 80, height: 0 };
              const subBubbleWidth = getBubbleWidth(subAspect, subDetailDimensions.width, titleWidth);
              const subDetailsHeight = subDetailDimensions.height;
              const subTotalHeight = getBubbleHeight(subAspect, titleHeight + 8 + subDetailsHeight);
              const subStartY = subPos.y - subTotalHeight / 2;
              const subDetailsY = subStartY + titleHeight - 8;
              // Derived from card geometry (not subDetailsHeight directly) so a
              // manual height override actually grows/shrinks the content area.
              const subDetailsBoxHeight = (subStartY + subTotalHeight) - subDetailsY;
              const subCardFill = toPastel(subAspect.color);

              return (
                <g key={`sub-aspect-${subAspect.id}`}>
                  {/* Unified sub-aspect card - single pastel rounded rectangle */}
                  <rect
                    x={subPos.x - subBubbleWidth / 2}
                    y={subStartY}
                    width={subBubbleWidth}
                    height={subTotalHeight}
                    rx="12"
                    ry="12"
                    fill={subCardFill}
                    stroke={CARD_BORDER_COLOR}
                    strokeWidth="1.5"
                    onClick={() => handleAspectClick(subAspect)}
                    onMouseDown={(e) => handleAspectMouseDown(e as any, subAspect.id, subPos)}
                    style={{ cursor: draggedAspectId === subAspect.id ? 'grabbing' : 'grab' }}
                  />
                  {/* Manual resize handle - drag to grow/shrink card width, double-click to auto-fit */}
                  <g
                    onMouseDown={(e) => handleResizeMouseDown(e as any, subAspect.id, subBubbleWidth)}
                    onDoubleClick={(e) => handleResizeDoubleClick(e as any, subAspect.id)}
                    style={{ cursor: 'ew-resize' }}
                  >
                    <rect
                      x={subPos.x + subBubbleWidth / 2 - 4}
                      y={subStartY}
                      width={8}
                      height={subTotalHeight}
                      fill="transparent"
                    />
                    <rect
                      x={subPos.x + subBubbleWidth / 2 - 1.5}
                      y={subPos.y - 6}
                      width={3}
                      height={12}
                      rx="1.5"
                      fill={CARD_BORDER_COLOR}
                      opacity={resizingAspectId === subAspect.id ? 0.9 : 0.35}
                    />
                  </g>
                  {/* Manual resize handle - drag to grow/shrink card height, double-click to auto-fit */}
                  <g
                    onMouseDown={(e) => handleHeightResizeMouseDown(e as any, subAspect.id, subTotalHeight)}
                    onDoubleClick={(e) => handleHeightResizeDoubleClick(e as any, subAspect.id)}
                    style={{ cursor: 'ns-resize' }}
                  >
                    <rect
                      x={subPos.x - subBubbleWidth / 2}
                      y={subStartY + subTotalHeight - 4}
                      width={subBubbleWidth}
                      height={8}
                      fill="transparent"
                    />
                    <rect
                      x={subPos.x - 6}
                      y={subStartY + subTotalHeight - 1.5}
                      width={12}
                      height={3}
                      rx="1.5"
                      fill={CARD_BORDER_COLOR}
                      opacity={resizingHeightAspectId === subAspect.id ? 0.9 : 0.35}
                    />
                  </g>
                  {subAspect.details.length > 0 && (
                    <line
                      x1={subPos.x - subBubbleWidth / 2 + 8}
                      x2={subPos.x + subBubbleWidth / 2 - 8}
                      y1={subStartY + titleHeight}
                      y2={subStartY + titleHeight}
                      stroke={CARD_BORDER_COLOR}
                      strokeWidth="1"
                      opacity="0.3"
                      style={{ pointerEvents: 'none' }}
                    />
                  )}
                  <text
                    x={subPos.x}
                    y={subStartY + titleHeight / 2}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize="10"
                    fontWeight="bold"
                    fill={CARD_BORDER_COLOR}
                    onMouseDown={(e) => handleAspectMouseDown(e as any, subAspect.id, subPos)}
                    style={{ cursor: draggedAspectId === subAspect.id ? 'grabbing' : 'grab', pointerEvents: 'auto', textTransform: 'uppercase', letterSpacing: '0.2px' }}
                  >
                    {subAspect.title.length > 12 ? (
                      <>
                        <tspan x={subPos.x} dy="0">{subAspect.title.substring(0, Math.ceil(subAspect.title.length / 2))}</tspan>
                        <tspan x={subPos.x} dy="12">{subAspect.title.substring(Math.ceil(subAspect.title.length / 2))}</tspan>
                      </>
                    ) : (
                      subAspect.title
                    )}
                  </text>

                  {/* Sub-aspect details content */}
                  {subAspect.details.length > 0 && (
                    <g>
                      {/* Use foreignObject to render HTML content */}
                      <foreignObject
                        x={subPos.x - subBubbleWidth / 2 + 8}
                        y={subDetailsY + 8}
                        width={subBubbleWidth - 16}
                        height={subDetailsBoxHeight - 16}
                        onClick={() => handleAspectClick(subAspect)}
                        style={{ pointerEvents: 'none', overflow: 'hidden' }}
                      >
                        <div style={{ fontSize: '9px', color: '#333', lineHeight: '1.3', overflow: 'hidden', width: '100%', height: '100%' }}>
                          {groupDetailsIntoRows(subAspect.details).map((row, rowIndex) => (
                            <div className="detail-row" key={`sub-detail-row-${rowIndex}`}>
                              {row.map(({ detail, index: detailIndex }) => (
                                <div
                                  className="bubble-detail"
                                  key={`sub-detail-preview-${detailIndex}`}
                                  style={{
                                    cursor: 'pointer',
                                    wordBreak: 'break-word',
                                    whiteSpace: 'normal',
                                    borderBottom: '1px solid #e0e0e0',
                                    paddingBottom: '2px',
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDetailClick(subAspect.id, detailIndex, detail, aspect.id);
                                  }}
                                >
                                  <div className="bubble-content" dangerouslySetInnerHTML={{
                                    __html: detail.content,
                                  }} />
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      </foreignObject>
                      {/* Add new detail button for sub-aspect */}
                      <g 
                        className="add-detail-button"
                        onClick={() => {
                          const updatedPlan = { ...plan };
                          const parentAsp = updatedPlan.aspects.find(a => a.id === aspect.id);
                          if (parentAsp && parentAsp.subAspects) {
                            const subAsp = parentAsp.subAspects.find(sa => sa.id === subAspect.id);
                            if (subAsp) {
                              const newDetail: Detail = {
                                id: Date.now().toString(),
                                content: 'New detail'
                              };
                              subAsp.details.push(newDetail);
                              updatedPlan.updatedAt = new Date();
                              onUpdate(updatedPlan);
                            }
                          }
                        }} 
                        style={{ cursor: 'pointer' }}
                      >
                        <circle
                          cx={subPos.x + subBubbleWidth / 2 - 8}
                          cy={subDetailsY - 6}
                          r="8"
                          fill="#4299e1"
                          stroke="#2c5282"
                          strokeWidth="1"
                        />
                        <text
                          x={subPos.x + subBubbleWidth / 2 - 8}
                          y={subDetailsY - 6}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize="12"
                          fontWeight="bold"
                          fill="white"
                          style={{ pointerEvents: 'none' }}
                        >
                          +
                        </text>
                      </g>
                    </g>
                  )}
                </g>
              );
            });
          })}

          {/* Draw center bubble on top */}
          <g onClick={handleMemberClick} style={{ cursor: 'pointer' }}>
            {plan.familyMember.photo ? (
              <>
                {/* Background circle */}
                <circle cx={CENTER_X} cy={CENTER_Y} r={CENTER_RADIUS} fill="#fff" stroke={CARD_BORDER_COLOR} strokeWidth="3" />
                {/* Photo as image */}
                <image
                  x={CENTER_X - CENTER_RADIUS + 5}
                  y={CENTER_Y - CENTER_RADIUS + 5}
                  width={CENTER_RADIUS * 2 - 10}
                  height={CENTER_RADIUS * 2 - 10}
                  href={plan.familyMember.photo}
                  preserveAspectRatio="xMidYMid slice"
                  style={{ clipPath: `circle(${CENTER_RADIUS - 5}px)` }}
                />
                {/* Name text below */}
                <text
                  x={CENTER_X}
                  y={CENTER_Y + CENTER_RADIUS + 34}
                  textAnchor="middle"
                  fontSize="34"
                  fontWeight="bold"
                  fill={CENTER_LABEL_COLOR}
                  style={{ textTransform: 'uppercase', letterSpacing: '1.5px' }}
                >
                  {plan.familyMember.name.length > 15
                    ? plan.familyMember.name.substring(0, 12) + '...'
                    : plan.familyMember.name}
                </text>
              </>
            ) : (
              /* Empty state - plain bold label, no box, matching the hand-drawn plan style */
              <text
                x={CENTER_X}
                y={CENTER_Y}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="44"
                fontWeight="bold"
                fill={CENTER_LABEL_COLOR}
                style={{ textTransform: 'uppercase', letterSpacing: '2px' }}
              >
                {plan.familyMember.name.length > 15
                  ? plan.familyMember.name.substring(0, 12) + '...'
                  : plan.familyMember.name}
              </text>
            )}
          </g>
          </g>
        </svg>

        <Box position="absolute" bottom={4} right={4} display="flex" gap={2} bg="white" p={2} borderRadius="md" boxShadow="sm">
          <Button size="sm" colorScheme="gray" variant="outline" onClick={() => setZoom(Math.max(0.5, zoom - 0.2))}>−</Button>
          <Text fontSize="sm" minW="50px" textAlign="center" lineHeight="2" color="gray.700">{Math.round(zoom * 100)}%</Text>
          <Button size="sm" colorScheme="gray" variant="outline" onClick={() => setZoom(Math.min(3, zoom + 0.2))}>+</Button>
          <Button size="sm" colorScheme="gray" variant="ghost" onClick={handleResetView} title="Weergave herstellen">⟲</Button>
        </Box>
      </Box>

      {editingDetailId ? (
        <Box w="300px" h="100%" bg="white" borderLeftWidth="1px" borderColor="gray.200" p={3} display="flex" flexDir="column" gap={3}>
          <VStack align="stretch" pb={2} borderBottom="1px solid" borderColor="gray.200" gap={2}>
            <HStack justify="space-between">
              <Text fontSize="sm" fontWeight="bold" color="gray.800">Detail bewerken</Text>
              <Button colorScheme="gray" variant="ghost" size="xs" onClick={() => {
                onEditingDetailIdChange(null);
                onEditingDetailValueChange('');
              }}>✕</Button>
            </HStack>
            {(() => {
              let aspect: LifeAspect | undefined;
              if (editingDetailId.parentAspectId) {
                const parentAspect = plan.aspects.find(a => a.id === editingDetailId.parentAspectId);
                if (parentAspect && parentAspect.subAspects) {
                  aspect = parentAspect.subAspects.find(sa => sa.id === editingDetailId.aspectId);
                }
              } else {
                aspect = plan.aspects.find(a => a.id === editingDetailId.aspectId);
              }
              const detail = aspect?.details[editingDetailId.index];
              return detail?.sections && detail.sections.length > 0 ? (
                <HStack gap={1} flexWrap="wrap" w="100%">
                  {detail.sections.map((section) => (
                    <Box
                      key={section.id}
                      bg="blue.100"
                      color="blue.700"
                      fontSize="xs"
                      px={2}
                      py={1}
                      borderRadius="sm"
                      fontWeight="500"
                    >
                      {section.title}
                    </Box>
                  ))}
                </HStack>
              ) : null;
            })()}
          </VStack>
          <Box flex={1} overflowY="auto">
            <WysiwygEditor
              value={editingDetailValue}
              onChange={onEditingDetailValueChange}
              onSave={handleSaveDetailEdit}
              onCancel={() => {
                onEditingDetailIdChange(null);
                onEditingDetailValueChange('');
              }}
            />
          </Box>
        </Box>
      ) : selected ? (
        <Box w="300px" h="100%" bg="white" borderLeftWidth="1px" borderColor="gray.200" p={3} display="flex" flexDir="column" gap={2} overflowY="auto">
          <HStack justify="space-between" pb={2} borderBottom="1px solid" borderColor="gray.200">
            <Text fontSize="sm" fontWeight="bold" color="gray.800">{selected.type === 'member' && 'Gezinslid'}{selected.type === 'aspect' && 'Facet'}{selected.type === 'detail' && 'Detail'}</Text>
            <Button colorScheme="gray" variant="ghost" size="xs" onClick={() => setSelected(null)}>✕</Button>
          </HStack>
          <Input value={editingValue} onChange={(e) => setEditingValue(e.target.value)} onKeyDown={handleKeyDown} placeholder="Voer waarde in..." autoFocus size="sm" />
          <HStack gap={2} w="100%">
            <Button colorScheme="blue" onClick={handleSave} flex={1} size="sm">Opslaan</Button>
            <Button colorScheme="gray" variant="outline" onClick={() => setSelected(null)} flex={1} size="sm">Sluiten</Button>
          </HStack>
        </Box>
      ) : expandedAspect ? (
        <Box w="300px" h="100%" bg="white" borderLeftWidth="1px" borderColor="gray.200" p={3} display="flex" flexDir="column" gap={2} overflowY="auto">
          <HStack justify="space-between" pb={2} borderBottom="1px solid" borderColor="gray.200">
            <Text fontSize="sm" fontWeight="bold" color="gray.700">Facet</Text>
            <Button colorScheme="gray" variant="ghost" size="xs" onClick={() => onExpandedAspectChange(null)}>✕</Button>
          </HStack>

          {/* Aspect Title Editing */}
          <VStack gap={1} align="stretch">
            <Text fontSize="xs" fontWeight="bold" color="gray.600">Naam</Text>
            <Input
              value={findAspectWithParent(plan.aspects, expandedAspect)?.aspect.title || ''}
              onChange={(e) => {
                const updatedPlan = { ...plan };
                const aspect = findAspectWithParent(updatedPlan.aspects, expandedAspect)?.aspect;
                if (aspect) {
                  aspect.title = e.target.value;
                  updatedPlan.updatedAt = new Date();
                  onUpdate(updatedPlan);
                }
              }}
              size="sm"
              placeholder="Facet naam"
            />
          </VStack>

          {/* Aspect Color Editing */}
          <VStack gap={2} align="stretch" borderBottom="1px solid" borderColor="gray.200" pb={3}>
            <Text fontSize="xs" fontWeight="bold" color="gray.600">Kleur</Text>
            <HStack gap={2}>
              <input
                type="color"
                value={findAspectWithParent(plan.aspects, expandedAspect)?.aspect.color || '#000000'}
                onChange={(e) => {
                  const updatedPlan = { ...plan };
                  const aspect = findAspectWithParent(updatedPlan.aspects, expandedAspect)?.aspect;
                  if (aspect) {
                    aspect.color = e.target.value;
                    updatedPlan.updatedAt = new Date();
                    onUpdate(updatedPlan);
                  }
                }}
                style={{
                  width: '40px',
                  height: '32px',
                  border: '1px solid #ccc',
                  borderRadius: '4px',
                  cursor: 'pointer',
                }}
              />
              <Text fontSize="xs" color="gray.500">
                {findAspectWithParent(plan.aspects, expandedAspect)?.aspect.color}
              </Text>
            </HStack>
          </VStack>

          {/* Details Header */}
          <Text fontSize="md" fontWeight="bold" color="gray.700" pt={2}>Details</Text>

          {/* Details List */}
          <VStack gap={0} align="stretch" flex={1} overflowY="auto">
            {findAspectWithParent(plan.aspects, expandedAspect)?.aspect.details.map((detail: Detail, index: number) => (
              <HStack 
                key={`detail-${index}`} 
                gap={1} 
                align="flex-start"
                py={1.5}
                px={2}
                borderBottom="1px solid"
                borderColor="gray.200"
                _hover={{ bg: "gray.50" }}
              >
                <Box 
                  flex={1}
                  fontSize="xs" 
                  color="gray.700" 
                  className="detail-content" 
                  overflow="hidden"
                  textOverflow="ellipsis"
                  whiteSpace="normal"
                  minW={0}
                  display="-webkit-box"
                  css={{
                    WebkitLineClamp: '2',
                    WebkitBoxOrient: 'vertical',
                  }}
                  dangerouslySetInnerHTML={{ __html: detail.content }} 
                />
                <HStack gap={0.5} flexShrink={0}>
                  {index > 0 && (
                    <Button
                      size="xs"
                      variant="ghost"
                      p={0.5}
                      minW="auto"
                      onClick={() => handleToggleDetailRow(expandedAspect, index)}
                      title={detail.startNewRow === false ? 'Zelfde rij als vorige (klik voor nieuwe rij)' : 'Nieuwe rij (klik om naast vorige te plaatsen)'}
                    >
                      {detail.startNewRow === false ? '⬌' : '⬇'}
                    </Button>
                  )}
                  {index > 0 && <Button size="xs" variant="ghost" p={0.5} minW="auto" onClick={() => handleMoveDetail(expandedAspect, index, 'up')}>↑</Button>}
                  {index < (findAspectWithParent(plan.aspects, expandedAspect)?.aspect.details.length || 0) - 1 && <Button size="xs" variant="ghost" p={0.5} minW="auto" onClick={() => handleMoveDetail(expandedAspect, index, 'down')}>↓</Button>}
                  <Button size="xs" variant="ghost" p={0.5} minW="auto" onClick={() => {
                    const parentAspectId = findAspectWithParent(plan.aspects, expandedAspect)?.parentId;
                    onEditingDetailIdChange({ aspectId: expandedAspect, index, parentAspectId });
                    onEditingDetailValueChange(detail.content);
                  }}>✏️</Button>
                  <Button size="xs" variant="ghost" p={0.5} minW="auto" onClick={() => handleRemoveDetail(expandedAspect, index)}>🗑</Button>
                </HStack>
              </HStack>
            ))}
          </VStack>

          <Box borderTop="1px solid" borderTopColor="gray.200" pt={3} mt="auto">
            <HStack gap={2}>
              <Input placeholder="Voeg detail toe..." value={newDetailValue} onChange={(e) => setNewDetailValue(e.target.value)} size="sm" />
              <Button colorScheme="blue" size="sm" onClick={() => handleAddDetail(expandedAspect || '')}>+</Button>
            </HStack>
          </Box>
        </Box>
      ) : null}
    </HStack>
  );
});
