import React, { useRef, useState, useEffect } from 'react';
import {
  Box,
  Button,
  HStack,
  VStack,
  Text,
} from '@chakra-ui/react';
import { planToDSL, dslToPlan } from '../types/planDSL';
import type { FamilyPlan } from '../types';
import { pickedImageToDataUrl } from '../imageUpload';

interface CodeEditorProps {
  plan: FamilyPlan;
  onPlanChange: (plan: FamilyPlan) => void;
  onClose: () => void;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({ plan, onPlanChange, onClose }) => {
  const initialCode = planToDSL(plan);
  const [code, setCode] = useState(initialCode);
  const [history, setHistory] = useState<string[]>([initialCode]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [error, setError] = useState<string>('');
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<Date | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Set right before we call onPlanChange ourselves, so the plan-sync effect
  // below doesn't wipe the undo history in response to our own update.
  const skipNextPlanSyncRef = useRef(false);
  const lastAppliedCodeRef = useRef(initialCode);

  // Sync code state when plan changes from outside
  useEffect(() => {
    if (skipNextPlanSyncRef.current) {
      skipNextPlanSyncRef.current = false;
      return;
    }
    const newCode = planToDSL(plan);
    setCode(newCode);
    setHistory([newCode]);
    setHistoryIndex(0);
    lastAppliedCodeRef.current = newCode;
  }, [plan]);

  // Auto-save: apply the DSL as soon as it parses without errors
  useEffect(() => {
    if (code === lastAppliedCodeRef.current) return;

    const timer = setTimeout(() => {
      const { plan: newPlan, errors: parseErrors } = dslToPlan(code);
      if (parseErrors.length > 0) return;

      lastAppliedCodeRef.current = code;
      skipNextPlanSyncRef.current = true;
      onPlanChange(newPlan);
      setError('');
      setLastAutoSavedAt(new Date());
    }, 800);

    return () => clearTimeout(timer);
  }, [code, onPlanChange]);

  // Handle keyboard shortcuts for undo/redo
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
      }
    };

    const textarea = textareaRef.current;
    if (textarea) {
      textarea.addEventListener('keydown', handleKeyDown);
      return () => textarea.removeEventListener('keydown', handleKeyDown);
    }
  }, [history, historyIndex]);

  const handleUndo = () => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      setCode(history[newIndex]);
      updateSuggestions(history[newIndex], 0);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      setHistoryIndex(newIndex);
      setCode(history[newIndex]);
      updateSuggestions(history[newIndex], 0);
    }
  };

  const addToHistory = (newCode: string) => {
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(newCode);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
  };

  // Handle code change with real-time error detection
  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newCode = e.target.value;
    setCode(newCode);
    addToHistory(newCode);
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
    lastAppliedCodeRef.current = code;
    skipNextPlanSyncRef.current = true;
    onPlanChange(newPlan);
    setLastAutoSavedAt(new Date());
    alert(`✓ Plan bijgewerkt!\n${newPlan.aspects.length} facetten geladen`);
  };

  const handleReset = () => {
    const resetCode = planToDSL(plan);
    setCode(resetCode);
    lastAppliedCodeRef.current = resetCode;
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Converts/downscales to a format the sanitizer keeps (or shows a message), so the
    // image is not silently dropped when the plan is next loaded or saved.
    void pickedImageToDataUrl(file).then((base64) => {
      if (!base64) return;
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
    });
    // Allow picking the same file again after a refusal.
    e.target.value = '';
  };

  return (
    <VStack h="100vh" bg="gray.900" color="white" p={4} gap={3} align="stretch">
      <HStack justify="space-between" pb={2} borderBottom="1px solid" borderColor="gray.700">
        <Text fontSize="lg" fontWeight="bold">
          📝 Gezinsplan Code Editor
        </Text>
        <HStack>
          <Button 
            colorScheme="blue" 
            variant="ghost" 
            size="sm" 
            onClick={() => setIsInfoOpen(true)} 
            color="white"
            title="Info about code editor"
          >
            ℹ️ Info
          </Button>
          <Button colorScheme="gray" variant="ghost" size="sm" onClick={onClose} color="white">
            ✕ Sluiten
          </Button>
        </HStack>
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
            fontFamily="Monaco, Courier New, monospace"
            fontSize="13px"
            color="#e2e8f0"
            lineHeight="1.5"
            position="relative"
            overflowY="auto"
            overflowX="auto"
          >
            <textarea
              ref={textareaRef}
              value={code}
              onChange={handleChange}
              style={{
                position: 'relative',
                width: '100%',
                minHeight: '100%',
                fontFamily: 'Monaco, Courier New, monospace',
                fontSize: '13px',
                padding: '12px',
                backgroundColor: 'transparent',
                color: '#e2e8f0',
                border: 'none',
                outline: 'none',
                resize: 'none',
                lineHeight: '1.5',
                zIndex: 5,
                caretColor: '#e2e8f0',
                display: 'block',
                boxSizing: 'border-box',
              }}
              spellCheck="false"
            />
            
            {/* Display Layer: Hidden - textarea now shows text directly */}
            
            {/* Image Badge Overlays: Removed - using native textarea rendering instead */}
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

          {/* Auto-save Status */}
          {!error && lastAutoSavedAt && (
            <Text fontSize="xs" color="green.400">
              ✓ Automatisch opgeslagen om {lastAutoSavedAt.toLocaleTimeString('nl-BE')}
            </Text>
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
              colorScheme="gray"
              variant="outline"
              onClick={handleUndo}
              disabled={historyIndex === 0}
              size="sm"
              color="white"
              title="Ongedaan maken (Ctrl+Z)"
            >
              ↶ Ongedaan
            </Button>
            <Button
              colorScheme="gray"
              variant="outline"
              onClick={handleRedo}
              disabled={historyIndex === history.length - 1}
              size="sm"
              color="white"
              title="Opnieuw (Ctrl+Y)"
            >
              ↷ Opnieuw
            </Button>
            <Button
              colorScheme="green"
              onClick={handleApplyCode}
              flex={1}
              size="sm"
              color="white"
            >
              ✓ Toepassen
            </Button>
            <Button
              colorScheme="gray"
              variant="outline"
              onClick={handleReset}
              flex={1}
              size="sm"
              color="white"
            >
              ↻ Herstellen
            </Button>
            <Button
              colorScheme="blue"
              size="sm"
              onClick={() => document.getElementById('image-upload')?.click()}
              title="Afbeelding invoegen op cursorpositie"
              color="white"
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
                # Jongere: Joske
              </Text>
            </Box>

            <Box>
              <Text fontWeight="bold" color="cyan.300" mb={1}>
                Facet met kleur
              </Text>
              <Text fontFamily="mono" fontSize="11px" color="gray.400">
                ## Facetnaam (#FF6B6B)
              </Text>
              <Text fontSize="11px" color="gray.500" mt={1}>
                Sub-facetten (###) hebben ook hun eigen instelbare kleur.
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
                Details naast elkaar (horizontaal)
              </Text>
              <VStack gap={1} fontSize="11px" color="gray.400" align="flex-start" fontFamily="mono">
                <Text>- Linkerkolom</Text>
                <Text>-&gt; Rechterkolom</Text>
              </VStack>
              <Text fontSize="11px" color="gray.500" mt={1}>
                &quot;-&gt; &quot; plaatst een detail naast het vorige. &quot;- &quot; start altijd een nieuwe rij.
              </Text>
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

            <Box>
              <Text fontWeight="bold" color="cyan.300" mb={1}>
                Afbeelding toevoegen
              </Text>
              <VStack gap={1} fontSize="11px" color="gray.400" align="flex-start" fontFamily="mono">
                <Text>- Detail hoofd</Text>
                <Text>  ![alt tekst](url)</Text>
              </VStack>
            </Box>

            <Box>
              <Text fontWeight="bold" color="cyan.300" mb={1}>
                QR-code toevoegen
              </Text>
              <VStack gap={1} fontSize="11px" color="gray.400" align="flex-start" fontFamily="mono">
                <Text>- Detail hoofd</Text>
                <Text>  [qr: https://voorbeeld.com]</Text>
              </VStack>
            </Box>

            <Box>
              <Text fontWeight="bold" color="cyan.300" mb={1}>
                Tabel toevoegen
              </Text>
              <VStack gap={1} fontSize="11px" color="gray.400" align="flex-start" fontFamily="mono">
                <Text>- Detail hoofd</Text>
                <Text>  | Kolom 1 | Kolom 2 |</Text>
                <Text>  | --- | --- |</Text>
                <Text>  | Cel A | Cel B |</Text>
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

      {isInfoOpen && (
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
          onClick={() => setIsInfoOpen(false)}
        >
          <Box
            bg="gray.800"
            color="white"
            borderRadius="lg"
            p={8}
            maxW="500px"
            maxH="80vh"
            overflowY="auto"
            onClick={(e) => e.stopPropagation()}
          >
            <HStack justify="space-between" mb={6}>
              <Text fontSize="lg" fontWeight="bold">
                ℹ️ Over de Code Editor
              </Text>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsInfoOpen(false)}
                color="white"
                _hover={{ bg: 'gray.700' }}
              >
                ✕
              </Button>
            </HStack>

            <VStack align="start" gap={4}>
              <Box>
                <Text fontWeight="bold" mb={2}>
                  Geavanceerde Modus
                </Text>
                <Text fontSize="sm" color="gray.300">
                  De code editor is een geavanceerde manier om je gezinsplan te beheren via een tekstgebaseerde DSL (Domain Specific Language). Dit is niet voor iedereen, maar voor wie het beheerst, biedt het aanzienlijke voordelen.
                </Text>
              </Box>

              <Box>
                <Text fontWeight="bold" mb={2}>
                  Snelheidsvoordeel
                </Text>
                <Text fontSize="sm" color="gray.300">
                  Zodra je vertrouwd bent met de syntaxis, kun je veel sneller grote wijzigingen aanbrengen. In plaats van door veel velden te klikken, schrijf je gewoon de code en pas je deze toe.
                </Text>
              </Box>

              <Box>
                <Text fontWeight="bold" mb={2}>
                  Bulkbewerkingen
                </Text>
                <Text fontSize="sm" color="gray.300">
                  Je kunt makkelijk meerdere facetten, details en secties tegelijk aanpassen met find/replace en andere tekstbewerkingstechnieken.
                </Text>
              </Box>

              <Box>
                <Text fontWeight="bold" mb={2}>
                  Tips
                </Text>
                <VStack align="start" fontSize="sm" color="gray.300" gap={1}>
                  <Text>• Volg de syntaxis nauwkeurig (beginnen met # voor jongere, ## voor facetten, - voor details)</Text>
                  <Text>• Kleurwaarden gebruiken voor facetten (bijv. #FF6B6B)</Text>
                  <Text>• Foto's toevoegen via de ![alt text](url) markdown syntax</Text>
                  <Text>• Real-time suggesties helpen je met de juiste structuur</Text>
                </VStack>
              </Box>

              <Button
                w="100%"
                colorScheme="blue"
                onClick={() => setIsInfoOpen(false)}
                mt={4}
              >
                Sluiten
              </Button>
            </VStack>
          </Box>
        </Box>
      )}
    </VStack>
  );
};
