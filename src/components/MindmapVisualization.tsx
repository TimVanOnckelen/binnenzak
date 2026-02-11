import React, { useState, useImperativeHandle, forwardRef } from 'react';
import {
  Box,
  VStack,
  HStack,
  Input,
  Button,
  Text,
} from '@chakra-ui/react';
import type { FamilyPlan, LifeAspect, Detail } from '../types';
import { WysiwygEditor } from './WysiwygEditor';
import './MindmapVisualization.css';

interface MindmapVisualizationProps {
  plan: FamilyPlan;
  onUpdate: (plan: FamilyPlan) => void;
  expandedAspect: string | null;
  onExpandedAspectChange: (aspectId: string | null) => void;
  editingDetailId: { aspectId: string; index: number } | null;
  onEditingDetailIdChange: (id: { aspectId: string; index: number } | null) => void;
  editingDetailValue: string;
  onEditingDetailValueChange: (value: string) => void;
}
interface SelectedElement {
  type: 'member' | 'aspect' | 'detail';
  id: string;
  parentId?: string;
}

export const MindmapVisualization = forwardRef<
  { exportToPNG: () => Promise<void>; exportToSVG: () => void },
  MindmapVisualizationProps
>(({ 
  plan, 
  onUpdate,
  expandedAspect,
  onExpandedAspectChange,
  editingDetailId,
  onEditingDetailIdChange,
  editingDetailValue,
  onEditingDetailValueChange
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
  const svgRef = React.useRef<SVGSVGElement>(null);

  const CENTER_X = 600;
  const CENTER_Y = 400;
  const CENTER_RADIUS = 70;
  const ASPECT_RADIUS = 280;

  const aspectCount = plan.aspects.length;
  const angleStep = (2 * Math.PI) / aspectCount;

  // Expose export functions through ref
  useImperativeHandle(ref, () => ({
    exportToPNG,
    exportToSVG,
  }));

  const calculateBubbleDimensions = (details: Detail[]): { width: number; height: number } => {
    // Prefer width over height, max 600px width (reduced from 800)
    const maxWidth = 600;
    const minWidth = 150;
    
    // Estimate longest detail by stripping HTML
    let maxDetailLength = 0;
    
    details.forEach(detail => {
      // Handle both old string format and new Detail format
      const contentStr = typeof detail === 'string' ? detail : (detail?.content || '');
      const text = contentStr.replace(/<[^>]*>/g, '');
      maxDetailLength = Math.max(maxDetailLength, text.length);
    });
    
    // Calculate width based on longest detail, prefer wider but more reasonable
    const estimatedWidth = Math.min(maxWidth, Math.max(minWidth, Math.ceil(maxDetailLength * 6.5) + 30));
    const contentWidth = estimatedWidth - 30; // Account for padding
    
    // Calculate height based on actual content
    let totalHeight = 0;
    const charPerLineAtWidth = contentWidth / 6.5; // More accurate character width estimate
    
    details.forEach(detail => {
      // Handle both old string format and new Detail format
      const contentStr = typeof detail === 'string' ? detail : (detail?.content || '');
      const text = contentStr.replace(/<[^>]*>/g, '').trim();
      const hasImage = /<img/.test(contentStr);
      const hasTable = /<table/.test(contentStr);
      
      if (!text && !hasImage && !hasTable) return; // Skip completely empty details
      
      let detailHeight = 0;
      
      // Text height
      if (text) {
        const estimatedLines = Math.max(1, Math.ceil(text.length / charPerLineAtWidth));
        detailHeight += estimatedLines * 16; // 16px per line (reduced from 18)
      }
      
      // Image height - flexible based on width
      if (hasImage) {
        // Assume average aspect ratio of 4:3 (width:height)
        const estimatedImageHeight = contentWidth * 0.75; // 4:3 aspect ratio
        detailHeight += estimatedImageHeight + 6; // 6px margin around image
      }
      
      // Table height - flexible
      if (hasTable) {
        // Tables typically need 60-80px base + content
        detailHeight += 80;
      }
      
      totalHeight += detailHeight + 10; // 10px margin between details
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

  const handleAspectClick = (aspect: LifeAspect) => {
    onExpandedAspectChange(aspect.id);
    setSelected(null);
  };

  const handleMemberClick = () => {
    setSelected({ type: 'member', id: plan.familyMember.id });
    setEditingValue(plan.familyMember.name);
  };

  const handleDetailClick = (aspectId: string, detailIndex: number, detail: Detail) => {
    onEditingDetailIdChange({ aspectId, index: detailIndex });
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
    const aspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === editingDetailId.aspectId);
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
    const aspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === aspectId);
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
    const aspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === aspectId);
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
    const aspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === aspectId);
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

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 0 && e.shiftKey) {
      setIsPanning(true);
      // Account for zoom level so panning feels responsive at any zoom
      setPanStart({ x: e.clientX / zoom - panX / zoom, y: e.clientY / zoom - panY / zoom });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      // Scale movement by zoom level for consistent feel
      const newPanX = (e.clientX / zoom - panStart.x) * zoom;
      const newPanY = (e.clientY / zoom - panStart.y) * zoom;
      setPanX(newPanX);
      setPanY(newPanY);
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

  const exportToSVG = async () => {
    return new Promise<void>((resolve) => {
      if (!svgRef.current) {
        resolve();
        return;
      }
      
      // Clone the SVG to avoid modifying the original
      const svgClone = svgRef.current.cloneNode(true) as SVGSVGElement;
      
      // Ensure we export the full viewBox, not just visible area
      svgClone.setAttribute('viewBox', '0 0 1200 800');
      svgClone.setAttribute('width', '1200');
      svgClone.setAttribute('height', '800');
      
      // Fix image sizes in foreignObjects before export
      const foreignObjects = svgClone.querySelectorAll('foreignObject');
      foreignObjects.forEach((fo) => {
        const foElement = fo as SVGForeignObjectElement;
        const width = parseFloat(foElement.getAttribute('width') || '0');
        
        // Find images within this foreignObject
        const images = foElement.querySelectorAll('img');
        images.forEach((img) => {
          // Set explicit dimensions based on container, accounting for padding
          const availableWidth = width - 30; // 15px padding on each side
          img.setAttribute('style', `max-width: ${availableWidth}px; height: auto;`);
          img.setAttribute('width', Math.min(availableWidth, 300).toString());
        });
      });
      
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
      
      // Remove all transform groups (zoom/pan containers) to export at normal view
      const allGroups = svgClone.querySelectorAll('g');
      allGroups.forEach((group) => {
        // Only remove groups that have a transform attribute (zoom/pan groups)
        if (group.hasAttribute('transform')) {
          // Move children up to parent
          while (group.firstChild) {
            group.parentNode?.insertBefore(group.firstChild, group);
          }
          group.remove();
        }
      });
      
      // Remove all add-detail buttons
      const addDetailButtons = svgClone.querySelectorAll('.add-detail-button');
      addDetailButtons.forEach(btn => btn.remove());
      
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
      resolve();
    });
  };

  const exportToPNG = async () => {
    return new Promise<void>((resolve) => {
      if (!svgRef.current) {
        resolve();
        return;
      }
      
      // Use a canvas to convert SVG to PNG
      const svgClone = svgRef.current.cloneNode(true) as SVGSVGElement;
      
      // Ensure we export the full viewBox, not just visible area
      svgClone.setAttribute('viewBox', '0 0 1200 800');
      svgClone.setAttribute('width', '1200');
      svgClone.setAttribute('height', '800');
      
      // Fix image sizes in foreignObjects before export
      const foreignObjects = svgClone.querySelectorAll('foreignObject');
      foreignObjects.forEach((fo) => {
        const foElement = fo as SVGForeignObjectElement;
        const width = parseFloat(foElement.getAttribute('width') || '0');
        
        // Find images within this foreignObject
        const images = foElement.querySelectorAll('img');
        images.forEach((img) => {
          // Set explicit dimensions based on container, accounting for padding
          const availableWidth = width - 30; // 15px padding on each side
          img.setAttribute('style', `max-width: ${availableWidth}px; height: auto; display: block;`);
          img.setAttribute('width', Math.min(availableWidth, 300).toString());
        });
      });
      
      // Add CSS styles to the SVG for proper rendering
      const styleElement = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      styleElement.textContent = `
        @import url('https://fonts.googleapis.com/css2?family=Roboto:wght@400;600;700&display=swap');
        svg { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
        .detail-content { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; }
        .detail-content strong { font-weight: 600; }
        .detail-content em { font-style: italic; }
        .detail-content s { text-decoration: line-through; }
        .detail-content table { border-collapse: collapse; font-size: 10px; margin: 4px 0; }
        .detail-content table td,
        .detail-content table th { border: 1px solid #999; padding: 2px 4px; }
        .detail-content table th { background-color: #f0f0f0; font-weight: 600; }
        .detail-content img { max-width: 100%; height: auto; margin: 4px 0; border-radius: 2px; display: block; }
        .detail-content ul, .detail-content ol { padding-left: 12px; margin: 2px 0; }
        .detail-content li { margin-bottom: 1px; }
        .detail-content p { margin: 2px 0; }
      `;
      svgClone.insertBefore(styleElement, svgClone.firstChild);
      
      // Remove all transform groups (zoom/pan containers) to export at normal view
      const allGroups = svgClone.querySelectorAll('g');
      allGroups.forEach((group) => {
        // Only remove groups that have a transform attribute (zoom/pan groups)
        if (group.hasAttribute('transform')) {
          // Move children up to parent
          while (group.firstChild) {
            group.parentNode?.insertBefore(group.firstChild, group);
          }
          group.remove();
        }
      });
      
      // Remove all add-detail buttons
      const addDetailButtons = svgClone.querySelectorAll('.add-detail-button');
      addDetailButtons.forEach(btn => btn.remove());
      
      // Set proper dimensions
      svgClone.setAttribute('width', '1200');
      svgClone.setAttribute('height', '800');
      
      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(svgClone);
      
      // Create canvas and draw SVG using base64 data URL
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 800;
      const ctx = canvas.getContext('2d');
      
      if (!ctx) {
        resolve();
        return;
      }
      
      // Use base64 encoded data URL to avoid CORS taint
      const base64String = btoa(unescape(encodeURIComponent(svgString)));
      const dataUrl = `data:image/svg+xml;base64,${base64String}`;
      
      const img = new Image();
      img.onload = () => {
        ctx.fillStyle = '#f9fafb'; // gray.50
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        
        // Download PNG
        canvas.toBlob((blob) => {
          if (!blob) {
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
          resolve();
        });
      };
      img.onerror = () => {
        console.error('Failed to load SVG for PNG export');
        resolve();
      };
      img.src = dataUrl;
    });
  };

  const getTextColor = (hexColor: string): string => {
    const r = parseInt(hexColor.slice(1, 3), 16);
    const g = parseInt(hexColor.slice(3, 5), 16);
    const b = parseInt(hexColor.slice(5, 7), 16);
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;
    return brightness > 128 ? '#1a202c' : '#ffffff';
  };

  const createCurvedPath = (startX: number, startY: number, endX: number, endY: number): string => {
    // Create a straight line with a right-angle corner
    const midX = (startX + endX) / 2;
    const dy = endY - startY;
    const cornerY = startY + dy * 0.5; // Middle height
    
    // Use straight lines with a corner
    return `M ${startX} ${startY} L ${midX} ${cornerY} L ${endX} ${endY}`;
  };

  const handleAspectMouseDown = (e: React.MouseEvent, aspectId: string, pos: { x: number; y: number }) => {
    if (e.button === 0 && !e.ctrlKey && !e.shiftKey) {
      e.stopPropagation();
      setDraggedAspectId(aspectId);
      setDragOffset({
        x: e.clientX / zoom - pos.x + panX / zoom,
        y: e.clientY / zoom - pos.y + panY / zoom,
      });
    }
  };

  const handleAspectMouseMove = (e: React.MouseEvent) => {
    if (draggedAspectId) {
      const newX = e.clientX / zoom - dragOffset.x - panX / zoom;
      const newY = e.clientY / zoom - dragOffset.y - panY / zoom;
      const updatedPlan = { ...plan };
      const aspect = updatedPlan.aspects.find(a => a.id === draggedAspectId);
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

  return (
    <HStack gap={0} align="stretch" w="100%" h="100%">
      <Box 
        flex={1} 
        h="100%" 
        overflow="hidden" 
        position="relative"
        bg="gray.100"
        userSelect="none"
        onMouseDown={handleMouseDown}
        onMouseMove={(e) => {
          if (draggedAspectId) handleAspectMouseMove(e);
          else handleMouseMove(e);
        }}
        onMouseUp={() => {
          if (draggedAspectId) handleAspectMouseUp();
          else handleMouseUp();
        }}
        onMouseLeave={() => {
          if (draggedAspectId) handleAspectMouseUp();
          else handleMouseUp();
        }}
        onWheel={handleWheel}
        cursor={isPanning ? 'grabbing' : draggedAspectId ? 'grabbing' : 'grab'}
      >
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
          {plan.aspects.map(() => {
            return null;
          })}

          {/* Draw all lines first (behind everything) */}
          {plan.aspects.map((aspect: LifeAspect, index: number) => {
            const pos = getAspectPosition(aspect, index);
            const titleHeight = 45;
            const detailsHeight = aspect.details.length > 0 ? Math.max(60, aspect.details.length * 25 + 10) : 0;
            const totalHeight = titleHeight + 10 + detailsHeight;
            const startY = pos.y - totalHeight / 2;

            return (
              <path 
                key={`line-${aspect.id}`} 
                d={createCurvedPath(CENTER_X, CENTER_Y, pos.x, startY)}
                stroke="#ddd" 
                strokeWidth="2"
                fill="none"
                strokeLinecap="round"
              />
            );
          })}

          {/* Draw all bubbles and details */}
          {plan.aspects.map((aspect: LifeAspect, index: number) => {
            const pos = getAspectPosition(aspect, index);
            const textColor = getTextColor(aspect.color);
            
            // Calculate title bubble size based on text length
            const titleLength = aspect.title.length;
            const titleWidth = Math.min(150, Math.max(90, titleLength * 7.5 + 20));
            const titleHeight = titleLength > 12 ? 70 : 50;
            
            const detailPadding = 15;
            const detailDimensions = aspect.details.length > 0 ? calculateBubbleDimensions(aspect.details) : { width: 100, height: 0 };
            const bubbleWidth = Math.max(detailDimensions.width, titleWidth);
            const detailsHeight = detailDimensions.height;
            const totalHeight = titleHeight + 10 + detailsHeight;
            const startY = pos.y - totalHeight / 2;
            const titleY = startY + titleHeight / 2;
            const detailsY = startY + titleHeight - 10;

            return (
              <g key={`aspect-${aspect.id}`}>
                {/* Title Bubble - Rounded Rectangle */}
                <rect 
                  x={pos.x - titleWidth / 2} 
                  y={startY}
                  width={titleWidth}
                  height={titleHeight}
                  rx="12" 
                  ry="12"
                  fill={aspect.color} 
                  stroke="#333" 
                  strokeWidth="2" 
                  onClick={() => handleAspectClick(aspect)}
                  onMouseDown={(e) => handleAspectMouseDown(e as any, aspect.id, pos)}
                  style={{ cursor: draggedAspectId === aspect.id ? 'grabbing' : 'grab', opacity: draggedAspectId === aspect.id ? 0.6 : 0.8 }} 
                />
                <text 
                  x={pos.x} 
                  y={titleY} 
                  textAnchor="middle" 
                  dominantBaseline="middle" 
                  fontSize="12" 
                  fontWeight="bold" 
                  fill={textColor} 
                  stroke={textColor === '#ffffff' ? '#333' : 'none'} 
                  strokeWidth={textColor === '#ffffff' ? '0.5' : '0'} 
                  onClick={() => handleAspectClick(aspect)} 
                  style={{ cursor: 'pointer', paintOrder: 'stroke', pointerEvents: 'none', wordWrap: 'break-word' }}>
                  {aspect.title.length > 15 ? (
                    <>
                      <tspan x={pos.x} dy="0">{aspect.title.substring(0, Math.ceil(aspect.title.length / 2))}</tspan>
                      <tspan x={pos.x} dy="1.2em">{aspect.title.substring(Math.ceil(aspect.title.length / 2))}</tspan>
                    </>
                  ) : (
                    aspect.title
                  )}
                </text>

                {/* Details Bubble - White */}
                {aspect.details.length > 0 && (
                  <g>
                    <rect 
                      x={pos.x - bubbleWidth / 2} 
                      y={detailsY} 
                      width={bubbleWidth} 
                      height={detailsHeight} 
                      rx="10" 
                      fill="white" 
                      stroke="#333" 
                      strokeWidth="2"
                      onClick={() => handleAspectClick(aspect)}
                      onMouseDown={(e) => handleAspectMouseDown(e as any, aspect.id, pos)}
                      style={{ cursor: draggedAspectId === aspect.id ? 'grabbing' : 'grab' }}
                    />
                    {/* Use foreignObject to render HTML content */}
                    <foreignObject
                      x={pos.x - bubbleWidth / 2 + detailPadding}
                      y={detailsY + detailPadding}
                      width={bubbleWidth - detailPadding * 2}
                      height={detailsHeight - detailPadding * 2}
                      onClick={() => handleAspectClick(aspect)}
                      style={{ pointerEvents: 'none', overflow: 'visible' }}
                    >
                      <div style={{ fontSize: '11px', color: '#333', lineHeight: '1.4', padding: '0 2px' }}>
                        {aspect.details.map((detail: Detail, detailIndex: number) => (
                          <div
                            key={`detail-preview-${detailIndex}`}
                            style={{
                              marginBottom: '8px',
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
                            <div style={{ marginBottom: detail.sections && detail.sections.length > 0 ? '4px' : '0' }}>
                              <span dangerouslySetInnerHTML={{
                                __html: detail.content,
                              }} />
                            </div>
                            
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
                                      maxHeight: '30px',
                                      overflow: 'hidden',
                                    }}>
                                      {section.content.replace(/<[^>]*>/g, '')}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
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

          {/* Draw center bubble on top */}
          <g onClick={handleMemberClick} style={{ cursor: 'pointer' }}>
            {plan.familyMember.photo ? (
              <>
                {/* Background circle */}
                <circle cx={CENTER_X} cy={CENTER_Y} r={CENTER_RADIUS} fill="#fff" stroke="#333" strokeWidth="3" />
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
                  y={CENTER_Y + CENTER_RADIUS + 20} 
                  textAnchor="middle" 
                  fontSize="14" 
                  fontWeight="bold" 
                  fill="#1a202c"
                >
                  {plan.familyMember.name}
                </text>
              </>
            ) : (
              <>
                {/* Empty state - white rounded rect */}
                <rect x={CENTER_X - CENTER_RADIUS} y={CENTER_Y - CENTER_RADIUS} width={CENTER_RADIUS * 2} height={CENTER_RADIUS * 2} rx="15" fill="#f0f0f0" stroke="#333" strokeWidth="3" />
                {/* Placeholder text */}
                <text 
                  x={CENTER_X} 
                  y={CENTER_Y - 10} 
                  textAnchor="middle" 
                  dominantBaseline="middle" 
                  fontSize="30"
                  fill="#ccc"
                >
                  📷
                </text>
                <text 
                  x={CENTER_X} 
                  y={CENTER_Y + 15} 
                  textAnchor="middle" 
                  fontSize="12" 
                  fontWeight="bold" 
                  fill="#1a202c"
                >
                  {plan.familyMember.name}
                </text>
              </>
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
          <HStack justify="space-between" pb={2} borderBottom="1px solid" borderColor="gray.200">
            <Text fontSize="sm" fontWeight="bold" color="gray.800">Detail bewerken</Text>
            <Button colorScheme="gray" variant="ghost" size="xs" onClick={() => {
              onEditingDetailIdChange(null);
              onEditingDetailValueChange('');
            }}>✕</Button>
          </HStack>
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
              value={plan.aspects.find((a: LifeAspect) => a.id === expandedAspect)?.title || ''}
              onChange={(e) => {
                const updatedPlan = { ...plan };
                const aspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === expandedAspect);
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
                value={plan.aspects.find((a: LifeAspect) => a.id === expandedAspect)?.color || '#000000'}
                onChange={(e) => {
                  const updatedPlan = { ...plan };
                  const aspect = updatedPlan.aspects.find((a: LifeAspect) => a.id === expandedAspect);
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
                {plan.aspects.find((a: LifeAspect) => a.id === expandedAspect)?.color}
              </Text>
            </HStack>
          </VStack>

          {/* Details Header */}
          <Text fontSize="md" fontWeight="bold" color="gray.700" pt={2}>Details</Text>

          {/* Details List */}
          <VStack gap={0} align="stretch" flex={1} overflowY="auto">
            {plan.aspects.find((a: LifeAspect) => a.id === expandedAspect)?.details.map((detail: Detail, index: number) => (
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
                  {index > 0 && <Button size="xs" variant="ghost" p={0.5} minW="auto" onClick={() => handleMoveDetail(expandedAspect, index, 'up')}>↑</Button>}
                  {index < (plan.aspects.find((a: LifeAspect) => a.id === expandedAspect)?.details.length || 0) - 1 && <Button size="xs" variant="ghost" p={0.5} minW="auto" onClick={() => handleMoveDetail(expandedAspect, index, 'down')}>↓</Button>}
                  <Button size="xs" variant="ghost" p={0.5} minW="auto" onClick={() => { onEditingDetailIdChange({ aspectId: expandedAspect, index }); onEditingDetailValueChange(detail.content); }}>✏️</Button>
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
