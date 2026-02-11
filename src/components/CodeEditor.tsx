import React, { useRef, useState } from 'react';
import {
  Box,
  Button,
  HStack,
  VStack,
  Text,
} from '@chakra-ui/react';
import { planToDSL, dslToPlan } from '../types/planDSL';
import type { FamilyPlan } from '../types';

interface CodeEditorProps {
  plan: FamilyPlan;
  onPlanChange: (plan: FamilyPlan) => void;
  onClose: () => void;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({ plan, onPlanChange, onClose }) => {
  const [code, setCode] = useState(planToDSL(plan));
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [error, setError] = useState<string>('');
  const [expandedImageIndex, setExpandedImageIndex] = useState<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Handle code change with real-time error detection
  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newCode = e.target.value;
    setCode(newCode);
    updateSuggestions(newCode, e.target.selectionStart);
    
    // Real-time error detection
    const { errors } = dslToPlan(newCode);
    if (errors.length > 0) {
      const errorMsg = errors.map((e) => `Regel ${e.line}: ${e.message}`).join('\n');
      setError(errorMsg);
    } else {
      setError('');
    }
  };

  const updateSuggestions = (text: string, cursorPos: number) => {
    const lines = text.substring(0, cursorPos).split('\n');
    const currentLine = lines[lines.length - 1].toLowerCase();
    
    const newSuggestions: string[] = [];

    if (currentLine.startsWith('#') && !currentLine.includes(':')) {
      newSuggestions.push('# Jongere: ');
    } else if (currentLine.startsWith('##')) {
      newSuggestions.push('## Facetnaam (kleur)');
    } else if (currentLine.startsWith('-')) {
      newSuggestions.push('- Detail toevoegen');
    } else if (currentLine === '') {
      newSuggestions.push('# Jongere: ', '## Facet', '- Detail');
    }

    setSuggestions(newSuggestions.slice(0, 3));
  };

  const handleApplySuggestion = (suggestion: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const lines = code.split('\n');
    const currentLineIndex = code.substring(0, textarea.selectionStart).split('\n').length - 1;
    
    if (suggestion.includes('Jongere:')) {
      lines[currentLineIndex] = '# Jongere: ';
    } else if (suggestion.includes('Facet')) {
      lines[currentLineIndex] = '## Facetnaam (#FF6B6B)';
    } else if (suggestion.includes('Detail')) {
      lines[currentLineIndex] = '- ';
    }

    setCode(lines.join('\n'));
  };

  const handleApplyCode = () => {
    const { plan: newPlan, errors } = dslToPlan(code);

    if (errors.length > 0) {
      const errorMsg = errors.map((e) => `Regel ${e.line}: ${e.message}`).join('\n');
      setError(errorMsg);
      return;
    }

    setError('');
    onPlanChange(newPlan);
    alert(`✓ Plan bijgewerkt!\n${newPlan.aspects.length} facetten geladen`);
  };

  const handleReset = () => {
    setCode(planToDSL(plan));
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target?.result as string;
      const filename = file.name.split('.')[0] || 'image';
      
      // Insert markdown image syntax at cursor position
      const textarea = textareaRef.current;
      if (!textarea) return;

      const cursorPos = textarea.selectionStart;
      const newCode = 
        code.substring(0, cursorPos) + 
        `![${filename}](${base64})` + 
        code.substring(cursorPos);
      
      setCode(newCode);
      
      // Focus textarea and move cursor after inserted image
      setTimeout(() => {
        textarea.focus();
        textarea.selectionStart = textarea.selectionEnd = cursorPos + `![${filename}](${base64})`.length;
      }, 0);
    };
    reader.readAsDataURL(file);
  };

  // Handle image deletion
  const handleDeleteImage = (startPos: number, length: number) => {
    const newCode = code.substring(0, startPos) + code.substring(startPos + length);
    setCode(newCode);
    updateSuggestions(newCode, startPos);
  };

  // Parse code to find image tags
  const parseCodeWithImages = () => {
    const imageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
    const parts: Array<{ type: 'text' | 'image'; content: string; alt: string; index: number }> = [];
    let lastIndex = 0;
    let imageCount = 0;
    let match;

    while ((match = imageRegex.exec(code)) !== null) {
      // Add text before image
      if (match.index > lastIndex) {
        parts.push({
          type: 'text',
          content: code.substring(lastIndex, match.index),
          alt: '',
          index: parts.length,
        });
      }
      // Add image tag
      parts.push({
        type: 'image',
        content: match[2], // base64 or url
        alt: match[1], // filename
        index: imageCount,
      });
      imageCount++;
      lastIndex = imageRegex.lastIndex;
    }

    // Add remaining text
    if (lastIndex < code.length) {
      parts.push({
        type: 'text',
        content: code.substring(lastIndex),
        alt: '',
        index: parts.length,
      });
    }

    return parts;
  };

  // Calculate pixel positions of image markdown for overlay badges
  const getImageOverlayPositions = () => {
    const imageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
    const positions: Array<{ startPos: number; length: number; alt: string; src: string }> = [];
    let match;

    while ((match = imageRegex.exec(code)) !== null) {
      positions.push({
        startPos: match.index,
        length: match[0].length,
        alt: match[1],
        src: match[2],
      });
    }

    return positions;
  };

  return (
    <VStack h="100vh" bg="gray.900" color="white" p={4} gap={3} align="stretch">
      <HStack justify="space-between" pb={2} borderBottom="1px solid" borderColor="gray.700">
        <Text fontSize="lg" fontWeight="bold">
          📝 Gezinsplan Code Editor
        </Text>
        <Button colorScheme="gray" variant="ghost" size="sm" onClick={onClose}>
          ✕ Sluiten
        </Button>
      </HStack>

      <HStack gap={2} flex={1} align="stretch" minH={0}>
        {/* Code Editor */}
        <VStack flex={1} align="stretch" gap={2} minW={0}>
          {/* Code Display with Inline Image Tags */}
          <Box
            flex={1}
            bg="#1a202c"
            borderRadius="md"
            border="1px solid"
            borderColor="gray.700"
            p={3}
            overflowY="auto"
            fontFamily="Monaco, Courier New, monospace"
            fontSize="13px"
            color="#e2e8f0"
            lineHeight="1.5"
            position="relative"
          >
            {/* Transparent textarea for editing (hides the actual code) */}
            <textarea
              ref={textareaRef}
              value={code}
              onChange={handleChange}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                fontFamily: 'Monaco, Courier New, monospace',
                fontSize: '13px',
                padding: '12px',
                backgroundColor: 'transparent',
                color: 'transparent',
                border: 'none',
                outline: 'none',
                resize: 'none',
                lineHeight: '1.5',
                zIndex: 5,
                caretColor: '#e2e8f0', // Make cursor visible
              }}
              spellCheck="false"
            />
            
            {/* Display Layer: Show only text parts (no image markdown) */}
            <VStack
              align="stretch"
              gap={0}
              pointerEvents="none"
              whiteSpace="pre-wrap"
              wordBreak="break-word"
              color="#e2e8f0"
            >
              {parseCodeWithImages().map((part, idx) => (
                <Box key={idx}>
                  {part.type === 'text' ? (
                    <Box>{part.content}</Box>
                  ) : null}
                </Box>
              ))}
            </VStack>
            
            {/* Image Badge Overlays (on top of textarea, hiding image markdown) */}
            {getImageOverlayPositions().map((img, imageIdx) => {
              // Calculate which image this is (count images up to this point)
              const codeBeforeImage = code.substring(0, img.startPos);
              const imageCountBefore = (codeBeforeImage.match(/!\[/g) || []).length;
              
              // Calculate line and column for positioning
              const linesBeforeImage = codeBeforeImage.split('\n');
              const lineIndex = linesBeforeImage.length - 1;
              const colIndex = linesBeforeImage[linesBeforeImage.length - 1].length;

              // Calculate pixel position (monospace font metrics)
              const charWidth = 7.8; // Monaco 13px monospace char width
              const lineHeight = 19.5; // 13px * 1.5 line height
              const x = colIndex * charWidth;
              const y = lineIndex * lineHeight; // Position at line start

              return (
                <HStack
                  key={imageIdx}
                  position="absolute"
                  top={`${y}px`}
                  left={`${x}px`}
                  gap={0}
                  zIndex={10}
                  pointerEvents="auto"
                  height="19px"
                  alignItems="center"
                >
                  <Button
                    size="xs"
                    bg="blue.600"
                    color="white"
                    _hover={{ bg: 'blue.700' }}
                    onClick={() => setExpandedImageIndex(imageCountBefore)}
                    borderRightRadius={0}
                    height="19px"
                    minHeight="19px"
                    padding="0 4px"
                    fontSize="10px"
                    lineHeight="1"
                  >
                    🖼️ {img.alt || 'Image'} ({(img.src.length / 1000).toFixed(1)}KB)
                  </Button>
                  <Button
                    size="xs"
                    bg="red.600"
                    color="white"
                    _hover={{ bg: 'red.700' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteImage(img.startPos, img.length);
                    }}
                    borderLeftRadius={0}
                    height="19px"
                    minHeight="19px"
                    padding="0 3px"
                    fontSize="10px"
                    lineHeight="1"
                    title="Afbeelding verwijderen"
                  >
                    ✕
                  </Button>
                </HStack>
              );
            })}
          </Box>

          {/* Error Display */}
          {error && (
            <Box
              bg="red.900"
              border="1px solid"
              borderColor="red.700"
              borderRadius="md"
              p={2}
              animation="0.2s ease-in-out"
            >
              <Text fontSize="xs" fontWeight="bold" color="red.200" mb={1}>
                ⚠️ Fouten gevonden:
              </Text>
              <Text fontSize="xs" color="red.100" fontFamily="mono" whiteSpace="pre-wrap">
                {error}
              </Text>
            </Box>
          )}

          {/* Intellisense Suggestions */}
          {suggestions.length > 0 && (
            <Box
              bg="gray.800"
              border="1px solid"
              borderColor="gray.700"
              borderRadius="md"
              p={2}
            >
              <Text fontSize="xs" fontWeight="bold" mb={2} color="gray.400">
                Suggesties
              </Text>
              <VStack gap={1} align="stretch">
                {suggestions.map((suggestion, i) => (
                  <Button
                    key={i}
                    size="sm"
                    variant="ghost"
                    justifyContent="flex-start"
                    onClick={() => handleApplySuggestion(suggestion)}
                    fontSize="sm"
                    color="white"
                    _hover={{ bg: 'gray.700' }}
                  >
                    {suggestion}
                  </Button>
                ))}
              </VStack>
            </Box>
          )}

          {/* Action Buttons */}
          <HStack gap={2} w="100%">
            <Button
              colorScheme="green"
              onClick={handleApplyCode}
              flex={1}
              size="sm"
            >
              ✓ Toepassen
            </Button>
            <Button
              colorScheme="gray"
              variant="outline"
              onClick={handleReset}
              flex={1}
              size="sm"
            >
              ↻ Herstellen
            </Button>
            <Button
              colorScheme="blue"
              size="sm"
              onClick={() => document.getElementById('image-upload')?.click()}
              title="Afbeelding invoegen op cursorpositie"
            >
              🖼️ Afbeelding
            </Button>
            <input
              id="image-upload"
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              style={{ display: 'none' }}
            />
          </HStack>
        </VStack>

        {/* Documentation Panel */}
        <Box
          w="300px"
          bg="gray.800"
          p={3}
          borderRadius="md"
          border="1px solid"
          borderColor="gray.700"
          overflowY="auto"
          fontSize="xs"
        >
          <Text fontWeight="bold" mb={3} fontSize="sm">
            📖 Syntaxis Help
          </Text>
          <VStack align="stretch" gap={3} whiteSpace="pre-wrap" color="gray.300">
            <Box>
              <Text fontWeight="bold" color="cyan.300" mb={1}>
                Jongere
              </Text>
              <Text fontFamily="mono" fontSize="11px" color="gray.400">
                # Jongere: Voornaam
              </Text>
            </Box>

            <Box>
              <Text fontWeight="bold" color="cyan.300" mb={1}>
                Facet met kleur
              </Text>
              <Text fontFamily="mono" fontSize="11px" color="gray.400">
                ## Facetnaam (#FF6B6B)
              </Text>
            </Box>

            <Box>
              <Text fontWeight="bold" color="cyan.300" mb={1}>
                Details & Markdown
              </Text>
              <VStack gap={1} fontSize="11px" color="gray.400" align="flex-start" fontFamily="mono">
                <Text>- Gewone tekst</Text>
                <Text>- **vet** of __vet__</Text>
                <Text>- *italic* of _italic_</Text>
                <Text>- ![alt](url) afbeelding</Text>
              </VStack>
            </Box>

            <Box>
              <Text fontWeight="bold" color="cyan.300" mb={1}>
                Sections in Details
              </Text>
              <VStack gap={1} fontSize="11px" color="gray.400" align="flex-start" fontFamily="mono">
                <Text>- Detail hoofd</Text>
                <Text>  * Sectie 1: inhoud</Text>
                <Text>  * Sectie 2: inhoud</Text>
              </VStack>
            </Box>

            <Box pt={2} borderTop="1px solid" borderColor="gray.700">
              <Text fontWeight="bold" color="yellow.300" mb={1}>
                Kleuren
              </Text>
              <VStack gap={1} fontSize="11px" color="gray.400" align="flex-start">
                <Text>#FF6B6B - Rood</Text>
                <Text>#4ECDC4 - Teal</Text>
                <Text>#45B7D1 - Blauw</Text>
                <Text>#FFA07A - Koraal</Text>
                <Text>#98D8C8 - Mint</Text>
                <Text>#F7DC6F - Geel</Text>
                <Text>#BB8FCE - Paars</Text>
                <Text>#85C1E2 - Lichtblauw</Text>
              </VStack>
            </Box>
          </VStack>
        </Box>
      </HStack>

      {/* Image Preview Modal */}
      {expandedImageIndex !== null && (
        <Box
          position="fixed"
          top={0}
          left={0}
          right={0}
          bottom={0}
          bg="rgba(0, 0, 0, 0.7)"
          display="flex"
          alignItems="center"
          justifyContent="center"
          zIndex={1000}
          onClick={() => setExpandedImageIndex(null)}
        >
          <Box
            bg="gray.800"
            color="white"
            borderRadius="lg"
            p={4}
            maxW="600px"
            maxH="90vh"
            overflowY="auto"
            onClick={(e) => e.stopPropagation()}
          >
            <HStack justify="space-between" mb={3}>
              <Text fontWeight="bold">Afbeelding weergeven</Text>
              <Button size="sm" colorScheme="gray" variant="ghost" onClick={() => setExpandedImageIndex(null)}>
                ✕
              </Button>
            </HStack>

            {(() => {
              const positions = getImageOverlayPositions();
              const image = positions[expandedImageIndex];
              return image ? (
                <VStack gap={3} align="stretch">
                  <img
                    src={image.src}
                    alt={image.alt}
                    style={{
                      maxWidth: '100%',
                      maxHeight: '400px',
                      borderRadius: '8px',
                      objectFit: 'contain',
                    }}
                  />
                  <Box
                    bg="gray.900"
                    p={2}
                    borderRadius="md"
                    border="1px solid"
                    borderColor="gray.700"
                    maxH="150px"
                    overflowY="auto"
                  >
                    <Text fontSize="xs" color="gray.300" fontFamily="mono" whiteSpace="pre-wrap" wordBreak="break-all">
                      {`![${image.alt}](${image.src})`}
                    </Text>
                  </Box>
                  <Button
                    size="sm"
                    colorScheme="blue"
                    onClick={() => {
                      navigator.clipboard.writeText(`![${image.alt}](${image.src})`);
                      alert('Code gekopieerd naar klembord!');
                    }}
                  >
                    📋 Code kopiëren
                  </Button>
                </VStack>
              ) : null;
            })()}
          </Box>
        </Box>
      )}
    </VStack>
  );
};
