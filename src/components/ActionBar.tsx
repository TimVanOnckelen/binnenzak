import React, { useState } from 'react';
import {
  Box,
  HStack,
  Button,
  Text,
  VStack,
} from '@chakra-ui/react';
import { FiSave, FiDownload, FiImage, FiFileText } from 'react-icons/fi';
import { MdDriveFolderUpload } from 'react-icons/md';
import type { PageSize, PageOrientation } from '../types';

interface ActionBarProps {
  onNew?: () => void;
  onOpen?: () => void;
  onLoad?: () => void;
  onSave?: () => void;
  onExportPNG?: () => void;
  onExportSVG?: () => void;
  onToggleCodeEditor?: () => void;
  onShowDisclaimer?: () => void;
  onAddTemplate?: () => void;
  isExporting?: boolean;
  lastSavedTime?: Date | null;
  pageSize?: PageSize;
  onPageSizeChange?: (size: PageSize) => void;
  pageOrientation?: PageOrientation;
  onPageOrientationChange?: (orientation: PageOrientation) => void;
}

export const ActionBar: React.FC<ActionBarProps> = ({
  onNew,
  onLoad,
  onSave,
  onExportPNG,
  onExportSVG,
  onToggleCodeEditor,
  onShowDisclaimer,
  onAddTemplate,
  isExporting = false,
  lastSavedTime = null,
  pageSize = 'A4',
  onPageSizeChange,
  pageOrientation = 'landscape',
  onPageOrientationChange,
}) => {
  const [bestandOpen, setBestandOpen] = useState(false);

  const getLastSavedText = () => {
    if (!lastSavedTime) return '';
    const now = new Date();
    const diffSeconds = Math.floor((now.getTime() - lastSavedTime.getTime()) / 1000);
    
    if (diffSeconds < 60) {
      return 'Zojuist opgeslagen';
    } else if (diffSeconds < 3600) {
      const minutes = Math.floor(diffSeconds / 60);
      return `${minutes}m geleden opgeslagen`;
    } else {
      const hours = Math.floor(diffSeconds / 3600);
      return `${hours}u geleden opgeslagen`;
    }
  };

  return (
    <Box
      w="100%"
      h="auto"
      bg="gray.800"
      borderBottomWidth="1px"
      borderColor="gray.700"
      px={4}
      py={2}
      display="flex"
      alignItems="center"
      gap={4}
    >
      {/* App Title */}
      <Text fontSize="lg" fontWeight="bold" color="blue.400" minW="fit-content">
        🎯 Gezinsplan
      </Text>

      {/* Divider */}
      <Box w="1px" h="24px" bg="gray.600" />

      {/* Menu Items */}
      <HStack gap={1} position="relative">
        <Box position="relative">
          <Button 
            variant="ghost" 
            size="sm" 
            colorScheme="gray" 
            color="white" 
            fontSize="sm"
            onClick={() => setBestandOpen(!bestandOpen)}
          >
            Bestand ▼
          </Button>

          <Button 
            variant="ghost" 
            size="sm" 
            colorScheme="blue" 
            color="cyan.300" 
            fontSize="sm"
            onClick={onToggleCodeEditor}
            title="Open code editor"
          >
            {'<>'} Code
          </Button>

          <Button 
            variant="ghost" 
            size="sm" 
            colorScheme="gray" 
            color="white" 
            fontSize="sm"
            onClick={onShowDisclaimer}
            title="Over Gezinsplan"
          >
            ? Help
          </Button>
          {bestandOpen && (
            <VStack
              position="absolute"
              top="100%"
              left={0}
              bg="gray.700"
              borderWidth="1px"
              borderColor="gray.600"
              borderRadius="md"
              overflow="hidden"
              minW="180px"
              mt={1}
              zIndex={10}
              gap={0}
            >
              <Button
                variant="ghost"
                size="sm"
                w="100%"
                justifyContent="flex-start"
                borderRadius={0}
                color="white"
                onClick={() => {
                  onNew?.();
                  setBestandOpen(false);
                }}
                disabled={isExporting}
              >
                <FiFileText /> Nieuw plan
              </Button>
              <Box h="1px" bg="gray.600" w="100%" />
              <Button
                variant="ghost"
                size="sm"
                w="100%"
                justifyContent="flex-start"
                borderRadius={0}
                color="white"
                onClick={() => {
                  onAddTemplate?.();
                  setBestandOpen(false);
                }}
                disabled={isExporting}
              >
                <FiFileText /> Laad template
              </Button>
              <Box h="1px" bg="gray.600" w="100%" />
              <Button
                variant="ghost"
                size="sm"
                w="100%"
                justifyContent="flex-start"
                borderRadius={0}
                color="white"
                onClick={() => {
                  onSave?.();
                  setBestandOpen(false);
                }}
                disabled={isExporting}
              >
                <FiSave /> Opslaan
              </Button>
              <Button
                variant="ghost"
                size="sm"
                w="100%"
                justifyContent="flex-start"
                borderRadius={0}
                color="white"
                onClick={() => {
                  onLoad?.();
                  setBestandOpen(false);
                }}
                disabled={isExporting}
              >
                <MdDriveFolderUpload /> Openen
              </Button>
              <Box h="1px" bg="gray.600" w="100%" />
              <Button
                variant="ghost"
                size="sm"
                w="100%"
                justifyContent="flex-start"
                borderRadius={0}
                color="white"
                onClick={() => {
                  onExportPNG?.();
                  setBestandOpen(false);
                }}
                disabled={isExporting}
              >
                <FiImage /> Exporteer als PNG
              </Button>
              <Button
                variant="ghost"
                size="sm"
                w="100%"
                justifyContent="flex-start"
                borderRadius={0}
                color="white"
                onClick={() => {
                  onExportSVG?.();
                  setBestandOpen(false);
                }}
                disabled={isExporting}
              >
                <FiDownload /> Exporteer als SVG
              </Button>
            </VStack>
          )}
        </Box>
      </HStack>

      {/* Divider */}
      <Box w="1px" h="24px" bg="gray.600" />

      {/* Page size preference */}
      <HStack gap={1} minW="fit-content">
        <Text fontSize="xs" color="gray.400">Pagina</Text>
        <HStack gap={0} borderWidth="1px" borderColor="gray.600" borderRadius="md" overflow="hidden">
          {(['A4', 'A3'] as PageSize[]).map((size) => (
            <Button
              key={size}
              size="xs"
              borderRadius={0}
              variant={pageSize === size ? 'solid' : 'ghost'}
              colorScheme={pageSize === size ? 'blue' : 'gray'}
              color={pageSize === size ? 'white' : 'gray.300'}
              onClick={() => onPageSizeChange?.(size)}
              title={`Exporteer en pas op ${size}-formaat`}
            >
              {size}
            </Button>
          ))}
        </HStack>
        <HStack gap={0} borderWidth="1px" borderColor="gray.600" borderRadius="md" overflow="hidden">
          {([
            { value: 'landscape' as PageOrientation, label: 'Liggend' },
            { value: 'portrait' as PageOrientation, label: 'Staand' },
          ]).map(({ value, label }) => (
            <Button
              key={value}
              size="xs"
              borderRadius={0}
              variant={pageOrientation === value ? 'solid' : 'ghost'}
              colorScheme={pageOrientation === value ? 'blue' : 'gray'}
              color={pageOrientation === value ? 'white' : 'gray.300'}
              onClick={() => onPageOrientationChange?.(value)}
              title={label}
            >
              {label}
            </Button>
          ))}
        </HStack>
      </HStack>

      {/* Divider */}
      <Box flex={1} />

      {/* Auto-save Status */}
      {lastSavedTime && (
        <HStack fontSize="xs" color="gray.400" minW="fit-content" gap={1}>
          <FiSave size={14} />
          <Text>{getLastSavedText()}</Text>
        </HStack>
      )}
    </Box>
  );
};
