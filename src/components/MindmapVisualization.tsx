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
  editingDetailId: { aspectId: string; index: number; parentAspectId?: string } | null;
  onEditingDetailIdChange: (id: { aspectId: string; index: number; parentAspectId?: string } | null) => void;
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
  const ASPECT_RADIUS = 350; // Increased from 280 to spread bubbles further apart

  const aspectCount = plan.aspects.length;
  const angleStep = (2 * Math.PI) / aspectCount;

  // Expose export and fit functions through ref
  useImperativeHandle(ref, () => ({
    exportToPNG,
    exportToSVG,
    fitToView: handleFitToView,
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
      
      // Also check section content
      if (detail?.sections) {
        detail.sections.forEach(section => {
          const sectionText = section.content.replace(/<[^>]*>/g, '');
          maxDetailLength = Math.max(maxDetailLength, sectionText.length);
        });
      }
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
      
      if (!text && !hasImage && !hasTable && (!detail?.sections || detail.sections.length === 0)) return; // Skip completely empty details
      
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
      
      // Sections height
      if (detail?.sections && detail.sections.length > 0) {
        // Each section takes space: title (20px) + content (variable) + padding (8px)
        detail.sections.forEach(section => {
          let sectionHeight = 20; // Title
          const sectionText = section.content.replace(/<[^>]*>/g, '').trim();
          const hasImageInSection = /<img/.test(section.content);
          
          if (sectionText) {
            const sectionLines = Math.max(1, Math.ceil(sectionText.length / (charPerLineAtWidth / detail.sections!.length)));
            sectionHeight += sectionLines * 14; // 14px per line for section content
          }
          
          if (hasImageInSection) {
            sectionHeight += (contentWidth / detail.sections!.length) * 0.75; // Scaled image height
          }
          
          detailHeight += sectionHeight + 8;
        });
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

  const calculateContentBounds = () => {
    // Calculate bounding box for all content
    let minX = CENTER_X - CENTER_RADIUS;
    let maxX = CENTER_X + CENTER_RADIUS;
    let minY = CENTER_Y - CENTER_RADIUS;
    let maxY = CENTER_Y + CENTER_RADIUS;

    // Check each aspect
    plan.aspects.forEach((aspect, index) => {
      const pos = getAspectPosition(aspect, index);
      const titleLength = aspect.title.length;
      const titleWidth = Math.min(150, Math.max(90, titleLength * 7.5 + 20));
      const titleHeight = titleLength > 12 ? 70 : 50;

      const detailDimensions = aspect.details.length > 0 ? calculateBubbleDimensions(aspect.details) : { width: 100, height: 0 };
      const bubbleWidth = Math.max(detailDimensions.width, titleWidth);
      const detailsHeight = detailDimensions.height;
      const totalHeight = titleHeight + 10 + detailsHeight;
      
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
          const subBubbleWidth = Math.max(subDetailDimensions.width, subTitleWidth);
          const subDetailsHeight = subDetailDimensions.height;
          const subTotalHeight = subTitleHeight + 8 + subDetailsHeight;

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

  const handleFitToView = () => {
    if (!svgRef.current) return;
    
    const bounds = calculateContentBounds();
    const svg = svgRef.current;
    const rect = svg.getBoundingClientRect();
    const viewportWidth = rect.width;
    const viewportHeight = rect.height;
    
    // Calculate zoom to fit content
    const zoomX = viewportWidth / bounds.width;
    const zoomY = viewportHeight / bounds.height;
    const newZoom = Math.min(zoomX, zoomY) * 0.95; // 0.95 for some padding
    
    // Calculate pan to center content
    const newPanX = (viewportWidth / 2 / newZoom) - (bounds.x + bounds.width / 2);
    const newPanY = (viewportHeight / 2 / newZoom) - (bounds.y + bounds.height / 2);
    
    setZoom(newZoom);
    setPanX(newPanX);
    setPanY(newPanY);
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
      
        svgClone.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
        svgClone.setAttribute('width', Math.round(bounds.width).toString());
        svgClone.setAttribute('height', Math.round(bounds.height).toString());
        
        // Translate content to match viewBox
        const mainGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        mainGroup.setAttribute('transform', `translate(${-bounds.x}, ${-bounds.y})`);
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
      
        svgClone.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
        svgClone.setAttribute('width', Math.round(bounds.width).toString());
        svgClone.setAttribute('height', Math.round(bounds.height).toString());
        
        // Translate content to match viewBox
        const mainGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        mainGroup.setAttribute('transform', `translate(${-bounds.x}, ${-bounds.y})`);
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
        
        // Remove all add-detail buttons
        const addDetailButtons = svgClone.querySelectorAll('.add-detail-button');
        addDetailButtons.forEach(btn => btn.remove());
      
        const serializer = new XMLSerializer();
        const svgString = serializer.serializeToString(svgClone);
        
        // Create canvas and draw SVG using base64 data URL
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bounds.width);
        canvas.height = Math.round(bounds.height);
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
              
              return (
                <line
                  key={`sub-line-${subAspect.id}`}
                  x1={parentPos.x}
                  y1={parentPos.y}
                  x2={subPos.x}
                  y2={subPos.y}
                  stroke="#999"
                  strokeWidth="2"
                  opacity="0.6"
                  style={{ pointerEvents: 'none' }}
                />
              );
            });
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
            const titleY = startY + (titleLength > 15 ? titleHeight / 2 + 4 : titleHeight / 2);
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
                      <tspan x={pos.x} dy="14">{aspect.title.substring(Math.ceil(aspect.title.length / 2))}</tspan>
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
                      style={{ pointerEvents: 'none', overflow: 'hidden' }}
                    >
                      <div style={{ fontSize: '11px', color: '#333', lineHeight: '1.4', padding: '0 2px', overflow: 'hidden', width: '100%', height: '100%' }}>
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
              
              const textColor = getTextColor(subAspect.color);
              const titleLength = subAspect.title.length;
              const titleWidth = Math.min(120, Math.max(70, titleLength * 7 + 15));
              const titleHeight = titleLength > 12 ? 60 : 45;
              
              // Calculate sub-aspect detail bubble dimensions
              const subDetailDimensions = subAspect.details.length > 0 ? calculateBubbleDimensions(subAspect.details) : { width: 80, height: 0 };
              const subBubbleWidth = Math.max(subDetailDimensions.width, titleWidth);
              const subDetailsHeight = subDetailDimensions.height;
              const subTotalHeight = titleHeight + 8 + subDetailsHeight;
              const subStartY = subPos.y - subTotalHeight / 2;
              const subDetailsY = subStartY + titleHeight - 8;
              
              return (
                <g key={`sub-aspect-${subAspect.id}`}>
                  {/* Sub-aspect Title Bubble */}
                  <rect 
                    x={subPos.x - titleWidth / 2} 
                    y={subStartY}
                    width={titleWidth}
                    height={titleHeight}
                    rx="8" 
                    ry="8"
                    fill={subAspect.color} 
                    stroke="#333" 
                    strokeWidth="1.5" 
                    opacity="0.9"
                    onClick={() => handleAspectClick(subAspect)}
                    onMouseDown={(e) => handleAspectMouseDown(e as any, subAspect.id, subPos)}
                    style={{ cursor: draggedAspectId === subAspect.id ? 'grabbing' : 'grab' }}
                  />
                  <text 
                    x={subPos.x} 
                    y={subStartY + titleHeight / 2} 
                    textAnchor="middle" 
                    dominantBaseline="middle" 
                    fontSize="10" 
                    fontWeight="bold" 
                    fill={textColor}
                    onMouseDown={(e) => handleAspectMouseDown(e as any, subAspect.id, subPos)}
                    style={{ cursor: draggedAspectId === subAspect.id ? 'grabbing' : 'grab', pointerEvents: 'auto' }}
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
                  
                  {/* Sub-aspect Details Bubble */}
                  {subAspect.details.length > 0 && (
                    <g>
                      <rect 
                        x={subPos.x - subBubbleWidth / 2} 
                        y={subDetailsY} 
                        width={subBubbleWidth} 
                        height={subDetailsHeight} 
                        rx="8" 
                        fill="white" 
                        stroke="#333" 
                        strokeWidth="1.5"
                        opacity="0.95"
                        onClick={() => handleAspectClick(subAspect)}
                        onMouseDown={(e) => handleAspectMouseDown(e as any, subAspect.id, subPos)}
                        style={{ cursor: draggedAspectId === subAspect.id ? 'grabbing' : 'grab' }}
                      />
                      {/* Use foreignObject to render HTML content */}
                      <foreignObject
                        x={subPos.x - subBubbleWidth / 2 + 8}
                        y={subDetailsY + 8}
                        width={subBubbleWidth - 16}
                        height={subDetailsHeight - 16}
                        onClick={() => handleAspectClick(subAspect)}
                        style={{ pointerEvents: 'none', overflow: 'hidden' }}
                      >
                        <div style={{ fontSize: '9px', color: '#333', lineHeight: '1.3', overflow: 'hidden', width: '100%', height: '100%' }}>
                          {subAspect.details.map((detail: Detail, detailIndex: number) => (
                            <div
                              key={`sub-detail-preview-${detailIndex}`}
                              style={{
                                marginBottom: '4px',
                                cursor: 'pointer',
                                wordBreak: 'break-word',
                                whiteSpace: 'normal',
                                borderBottom: '1px solid #e0e0e0',
                                paddingBottom: '2px',
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDetailClick(subAspect.id, detailIndex, detail);
                              }}
                            >
                              <span dangerouslySetInnerHTML={{
                                __html: detail.content,
                              }} />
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
                  {plan.familyMember.name.length > 15 
                    ? plan.familyMember.name.substring(0, 12) + '...'
                    : plan.familyMember.name}
                </text>
              </>
            ) : (
              <>
                {/* Empty state - white rounded rect */}
                <rect x={CENTER_X - CENTER_RADIUS} y={CENTER_Y - CENTER_RADIUS} width={CENTER_RADIUS * 2} height={CENTER_RADIUS * 2} rx="15" fill="#f0f0f0" stroke="#333" strokeWidth="3" />
                {/* Just the name */}
                <text 
                  x={CENTER_X} 
                  y={CENTER_Y} 
                  textAnchor="middle" 
                  dominantBaseline="middle" 
                  fontSize="14" 
                  fontWeight="bold" 
                  fill="#1a202c"
                >
                  {plan.familyMember.name.length > 15 
                    ? plan.familyMember.name.substring(0, 12) + '...'
                    : plan.familyMember.name}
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
